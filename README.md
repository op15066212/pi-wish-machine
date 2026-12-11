# pi-wish-machine

**愿望不是目标，也不是假设。愿望 = 一句待解释的话（an utterance to be explained）。**

给 [pi](https://github.com/badlogic/pi-mono) 加一个愿望账本：用户说的原话原样存下，由模型提出若干候选解释，每条解释靠**真实命令 + 退出码 + 产物**取得支持，最后交给 ASPIC+ 论证引擎判定该交付哪一条。

- 愿望不携带真值，**永远不可判**；能被推翻的是从它读出来的解释。
- 「我做完了」不算证据（`kind=self-report` 只记录，不进论证）。
- 多条互斥解释同时站住时**不裁决**，把岔口抛回给用户。
- 连续两轮没有新证据就收场，写明卡在哪一步。

## 与 pi-goal 的区别

| | pi-goal | pi-wish-machine |
| --- | --- | --- |
| 语义单位 | 目标（objective） | 愿望（utterance） |
| 真值 | 目标有完成判据 | 愿望无真值、不可判 |
| 生命周期 | 循环直到完成 / 预算耗尽 | 判定 held 才交付；ambiguous 抛回用户；两轮无新证据收场 |
| 完成判定 | 审计器 | 只认外部证据（命令 + rc + 产物） |
| 冲突 | 一个目标 | 多解释互斥 → 论证引擎给 `und`，不裁决 |
| 复用 | — | 推理全交给 [Arg2P](https://github.com/tuProlog/arg2p-kt)（ASPIC+） |

## 四层结构（不可合并）

```text
愿望（原话，无真值，不可判）
  → 候选解释 H1..Hn（命题，有真值，可判、可废止）
    → 每条解释的证据（命令 + rc + 产物）→ IN / OUT / UND
      → 交付：被外部证据支持的那条解释的产物
```

## 插件是怎么工作的（机制）

一个 pi 扩展 = 一个导出的工厂函数，pi 启动时调它，它注册命令、工具和钩子。这个仓的三层：

```text
pi 进程
 ├─ 加载 package.json 的 pi.extensions → .pi/extensions/wish-machine/index.ts
 │    └─ export default (pi) => { 注册 5 个工具 / 1 个命令族 / 2 个钩子 }
 ├─ 命令 /wish  → 只改账本状态（不执行、不调模型）
 ├─ 工具 wish_* → 模型读写账本，返回结构化文本
 └─ 钩子
      ├─ before_agent_start   每轮开始前，把定义/约束/账本塞进上下文
      └─ agent_before_settle  这一轮要结束时，决定要不要继续（continue: true）
```

### 数据流

```text
/wish <原话>           → 账本: wish{rootId,raw} + mode{active}
/wish amend <原话>     → 账本: wish{relation:refines}（补充，旧话仍生效）
wish_amend({supersedes})→ 账本: wish{relation:supersedes, corrects}（改口，旧话退出求解）
wish_explain          → 账本: explanation{wishId, basedOn=求解原文哈希}
wish_evidence         → 账本: evidence{kind, command, rc, artifact}
wish_status           → 读账本 → judge() → held / ambiguous / unresolved
```

判定这一步不含自研推理：`judge()` 把「解释 + 证据」编译成 ASPIC+ 理论，交给 Arg2P 算 `labellings`（in/out/und），再把标签翻译回 `held / ambiguous / unresolved`。

### 三个注入面（给模型看的东西）

| 时机 | 内容 | 有界策略 |
| --- | --- | --- |
| `before_agent_start`（首轮） | 愿望定义 + 工具说明 | 只注入一次，账本里种 `briefing` 事件记住 |
| `before_agent_start`（之后每轮） | 生效约束 + 账本摘要 + 三行硬规则 | **指纹闸**：业务状态没变就不注入（否则 persistent message 会越积越长）；只展开当前活跃愿望 |
| `agent_before_settle` | 「继续取证」的提示，`continue: true` | 连续 `noProgressTurns` 轮无新事件就收场 |

### 为什么不破坏缓存

- **不碰 system prompt**：从头到尾不改 `systemPrompt` / `systemPromptOptions.sections`（改那个才会 cache miss），注入走 `before_agent_start` 返回的 message。
- **persistent message 有闸**：返回的 message 会存进会话，每轮都加一条就会越积越长。指纹只算**业务状态**（愿望/解释/证据/模式/约束），不算 `injection`/`settle`/`briefing` 这类记账事件——否则「注入」本身改变账本，摘要跟着变，就又注入一次，无限循环。
- 实测连发 4 次 `before_agent_start`：第一次注入 1166 字，第 2/3/4 次都返回 `undefined`。
- 愿望定义只在账本第一次用时注入一次，靠 `briefing` 事件记住。

命令的返回值 pi 会丢弃（`await command.handler(...)` 不取返回），所以 RPC 模式下读状态要用 `wish_status` 工具或直接看账本；`ctx.hasUI` 为假时命令完全不弹通知。

### 文件都在哪

| 文件 | 作用 |
| --- | --- |
| `.pi/extensions/wish-machine/index.ts` | 扩展壳：命令、工具、两个钩子 |
| `lib/wish.mjs` | 领域层：愿望/解释/证据的收敛与判定 |
| `lib/arg2p-adapter.mjs` | 领域 → ASPIC+ 理论的翻译（唯一推理入口） |
| `lib/ledger.mjs` | 账本：append-only + 哈希链 |
| `lib/constraint.mjs` | 约束层：用户随口说的「别动 C 盘」这类话，全局存、也可废止 |
| `lib/prompt.mjs` | 注入提示词正本 |
| `lib/config.mjs` | `~/.pi/agent/pi-wish.json` 的读写与默认值 |
| `lib/mode.mjs` | 模式常量（idle/active/paused/cleared）与当前模式读取 |
| `<cwd>/.pi/wish-machine/state.jsonl` | 每个项目的愿望账本 |
| `~/.pi/agent/pi-wish/constraints.jsonl` | 全局约束账本 |

## 安装

```sh
# 从仓库装（本地路径安装，pi 会记住并每次启动加载）
git clone https://github.com/op15066212/pi-wish-machine
pi install ./pi-wish-machine

# 不安装、只在一次会话里试
pi -e ./pi-wish-machine/.pi/extensions/wish-machine/index.ts
```

装完重启 pi（或 `/reload`），`wish_record` 等 5 个工具和 `/wish` 命令才出现。

运行时依赖只有 `@tuprolog/arg2p`（ASPIC+ 引擎，npm 安装时自动拉取）。

## 用法

```text
/wish 帮我把桌面整理一下              # 开始：登记原话（进账本，不执行）
/wish --tokens 500 帮我把桌面整理一下  # 同一条，带预算
/wish amend 只动图片和文档            # 追加补充：原话不删，两句都生效
/wish status                          # 报告当前愿望与进展
/wish pause   (别名 /wish off)         # 暂停，不再续跑
/wish resume  (别名 /wish on)          # 恢复
/wish clear   (别名 /wish stop)        # 清除当前愿望与待续跑，账本保留
/wish                                 # 看当前账本
```

命令与 /goal 同构，只把「目标」换成「愿望」；差别在语义：目标可以编辑，愿望的原话**不能编辑，只能追加更正**，所以那条命令叫 amend 而不是 edit。

## 愿望是持续的，不是一次性的

用户随时可以补一句、改口。同一愿望下的每条原话都**逐字**进账本（`rootId` 相同，后一句 `corrects` 指向前一句），但求解时用的是**一条唯一的原文**：

```text
愿望（逐字原话，共 2 句；生效 2 句）：
  [1] 帮我把桌面整理一下
  [2] 只动图片和文档
求解用原文（唯一）：
  | 帮我把桌面整理一下
  | 只动图片和文档
```

- **默认是补充**（`relation: refines`）：两句都生效，拼接成唯一原文。
- **改口由模型调用 `wish_amend({supersedes})`**：它读账本上的 `[1] [2]`，传编号或原文片段（`"整理桌面"`）。那句退出求解原文，但**仍留在账本里可查**，废止可连续叠加。
- 用户不需要记 id 或编号——那是给模型看的；用户只说一句自然语言。
- 求解原文永远逐字，不重写、不摘要、不美化；拼接只加分隔，不改字。

模型随后调用：

| 工具 | 作用 |
| --- | --- |
| `wish_record` | 逐字登记愿望，不解释、不执行 |
| `wish_explain` | 为愿望提出一条候选解释；同一 `about` 配不同 `value` 表示互斥 |
| `wish_evidence` | 给解释记证据：必须带 `command` 与 `rc`；`kind=external` 且 `rc=0` 才算支持 |
| `wish_revise` | 撤回解释或证据，**必须带理由**，依赖它的结论自动失效 |
| `wish_confirm` | 补完话后旧解释变 stale；如果它仍成立，用它重新绑定当前求解原文，重新参与判定 |
| `wish_amend` | 把用户刚说的一句追加到当前愿望；带 `supersedes`（编号或原文片段）表示改口，那句退出求解原文但留在账本 |
| `wish_status` | 读当前账本、判定与哈希链状态 |

账本落在 `<cwd>/.pi/wish-machine/state.jsonl`，只追加、带哈希链：改动任何一条，`wish_status` 会指到第几行对不上。

## 判定

| 判定 | 条件 | 模型该做什么 |
| --- | --- | --- |
| `held` | 站住的解释：一条，或多条彼此不互斥 | 交付它（们）的产物，附命令与 rc |
| `ambiguous` | 多条互斥解释同时站住，或互相攻击未决 | 不裁决，只推进无冲突部分，并问用户 |
| `unresolved` | 没有任何解释取得外部证据 | 不动手；先提解释或去取证 |

判定不是自评：把解释与证据编成 ASPIC+ 理论，由 Arg2P 算 `labellings`（`in` / `out` / `und`）。两条互斥解释各有一条支持规则时，引擎给 `und` —— 这正是「同级冲突不把任何一方当成已证」。

## RPC 模式（没有 TUI 时）

命令只改状态，**不返回文本**——pi 调用 `await command.handler(args, ctx)` 时丢弃返回值，这是宿主行为，扩展改不了。所以：

- 读状态用工具 `wish_status`（或直接看账本 `.pi/wish-machine/state.jsonl`）。
- 命令在 `ctx.hasUI` 为假时**完全静默**，不弹通知、不抢焦点。
- 实测（in-process，无模型调用）：

```text
session.prompt("/wish 帮我把桌面整理一下")
→ .pi/wish-machine/state.jsonl:
   事件 wish {"rootId":"w_d018a440","raw":"帮我把桌面整理一下"}
   事件 mode {"mode":"active","wishId":"w_d018a440"}
```

## 配置

与 pi-goal 的 `pi-goal.json` 同构，放在 pi 的 agent 目录（Windows：`%USERPROFILE%\.pi\agent\pi-wish.json`）。没有这个文件就用默认值；写坏了不崩，报 `invalid` 并继续用默认值。

```json
{
  "retryUsageLimits": false,
  "defaultWaitDelayMs": 300000,
  "continuationLimits": {
    "automaticTurns": 25,
    "noProgressTurns": 3
  },
  "requireArtifact": true
}
```

| 键 | 管什么 | 默认 |
| --- | --- | --- |
| continuationLimits.automaticTurns | 一段愿望最多自动续跑几轮，到数就停 | 25 |
| continuationLimits.noProgressTurns | 连续几轮没有新愿望/解释/证据就收场 | 3 |
| defaultWaitDelayMs | 等待下一次唤醒的默认间隔 | 300000 |
| requireArtifact | 外部证据是否必须带产物路径 | true |
| retryUsageLimits | 用量上限命中后是否重试 | false |

上下限是硬约束：`automaticTurns` 到数后本段愿望自动转 `paused`，不会无限跑；`noProgressTurns` 到数同样自动暂停。两者都是**真的会停**：测试里连续 8 次无新事件，第 6 次就不再续跑，且账本最后一条 `mode` 是 `paused`。

## 注入的提示词（最终版，逐字）

首次在账本上用到工具时，扩展把下面这段作为一条隐藏消息注入；**账本存在之后每轮只注入状态**，不重复烧 token。

```text
<wish-definition>
愿望 = 一句待解释的话（an utterance to be explained）。

它不是目标：不规定完成判据，不驱动「循环到达成」。
它不是假设：它没有真值，不能被证据支持，也不能被证据推翻。
它是事实：话确实这么说；只能追加更正，不能改写原话。

层级（四层不可合并）：
1 愿望：原话，无真值，不可判。
2 解释 H1..Hn：命题，有真值；可被证据支持，也可被更强的证据推翻；同一未知槽的不同取值互斥。
3 证据：命令 + 退出码 + 产物。只有 external 且 rc=0 才算支持；self-report 只记录，不算支持。
4 交付：只交付被外部证据支持（held）的那条解释的产物。

判定由 ASPIC+ 论证引擎（Arg2P）算，不靠自评：
held —— 站住的解释：交付它的产物，并把命令与 rc 写进交付说明。只有一条时交付那条；多条不互斥时都能交付。
ambiguous —— 多条互斥解释同时站住或互相攻击未决：不裁决，只推进无冲突部分，并向用户提出这个岔口。
unresolved —— 没有任何解释取得外部证据：不动手，先提候选解释或去取证。

硬规则：
不要用「我认为已完成」当证据。
不要一次推进两个互相冲突的结论。
两轮没有新证据就收场，并写明卡在哪一步。
</wish-definition>
```

同一份文本的正本是 `lib/prompt.mjs` 的 `DEFINITION`；README 与注入都读它，避免两处当真值。

## 技能

`skills/wish-machine/SKILL.md` 是给模型的完整操作手册（含五个反例：把愿望当目标、当假设、拿自报当证据、两条互斥却挑一条干、改写原话）。

## 测试

```sh
npm test          # 26 项：账本篡改、四种判定、撤回级联、stale/confirm、续跑上限、注入指纹闸
```

判据是真的跑过：

```text
tests 15   pass 15   fail 0
```

## 前驱、后继与待办

时间线、上游依赖、下游引用与完整待办清单在 [TIMELINE.md](TIMELINE.md)。

## 未覆盖（诚实列出）

| 没做 | 现状 | 影响 |
| --- | --- | --- |
| 独立的 TMS 理由维护 | 每次判定重建 ASPIC+ 理论，靠 Arg2P 重算标签，没有持久 IN/OUT 图 | 撤回能级联（重算），但看不到"这条结论当初靠哪条 justification" |
| AGM 的 minimality / recovery | 只做到"撤回 + 级联重算" | 收缩不保证最小，也不保证 recovery |
| 标准 Dung extension（preferred / stable） | 只有 Arg2P 给的 grounded 式标签 | 更精细的语义没算 |
| npm 发布 | 只能本地路径安装 | `pi install npm:pi-wish-machine` 现在会失败 |
| 多会话共享账本 | 账本按 cwd 落在 `.pi/wish-machine/state.jsonl` | 换目录就看不到旧愿望 |
| token 预算 | `/wish --tokens N` 只记进 mode，不计量也不中断 | 预算到点不会自动停；要靠 `automaticTurns` 兜底 |

## 复用声明

推理不自己写。论证、攻击、偏好、标签全部来自 **Arg2P**（ASPIC+ 的 Kotlin/JS 实现，MIT）：

```js
const g = Arg2p.of("f1 :=> d.\nf2 :=> -d.").graphs()[0];
// labellings: und:-d, und:d
```

本仓只做三件薄事：领域到 ASPIC+ 理论的翻译（`lib/arg2p-adapter.mjs`）、事件账本（`lib/ledger.mjs`）、pi 扩展壳（`.pi/extensions/wish-machine/index.ts`）。

## 许可

MIT。
