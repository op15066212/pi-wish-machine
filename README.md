# 🧾 pi-wish-machine — 愿望是待解释的话

给 [pi](https://github.com/badlogic/pi-mono) 加一个愿望账本：用户原话逐字存下，模型提出候选解释，
每条解释靠**真实命令 + 退出码 + 产物**取得支持，最后交给 ASPIC+ 论证引擎判定该交付哪一条。

理念来自 [Agent 可废止推理的形式化 2026](https://blog.lonae.com/posts/agent-2026-0hsZvO)：
信念库 = `(L, K, ≺, ⊢_d)`，K 只收证据，≺ 可废止，⊢_d 非单调——新证据可以让旧结论失效。

用法骨架对齐 [pi-goal](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-goal)；
因为语义不同，机制不同（那边是「目标必须达成」，这边是「愿望不可判，只有解释可判」）。

## ✨ 特性

- **愿望不可判**：`wish` 事件没有真值字段，代码里没有给愿望打真值的入口。
- **解释可废止**：一条解释有新证据就站住，被更强的证据击败就掉出去；原文一变，旧解释自动标 `stale`。
- **只认外部证据**：`external + rc=0` 才算支持；`self-report` 只记录，永不进理论。
- **不裁决同级冲突**：两条互斥解释都有证据时，Arg2P 给 `und`，判定 `ambiguous`，把岔口抛回给你。
- **append-only 账本**：带哈希链，改任何一条都会报出第几行对不上。
- **有界**：连续 `noProgressTurns` 轮没有新证据就收场；`automaticTurns` 到数自动暂停。
- **不动缓存**：不碰 system prompt；注入带指纹闸，状态没变就不重复注入。

## 📦 安装

```sh
git clone https://github.com/op15066212/pi-wish-machine
pi install ./pi-wish-machine
```

装完重启 pi（或 `/reload`），7 个 `wish_*` 工具与 `/wish` 命令才会出现。
不安装也可以只在一次会话里试：`pi -e ./pi-wish-machine/.pi/extensions/wish-machine/index.ts`。

运行时依赖只有 `@tuprolog/arg2p`（ASPIC+ 引擎，npm 安装时自动拉取）。

## 🚀 快速开始

```text
/wish 帮我把桌面整理一下          # 1 逐字登记原话
# 模型接着调用 wish_explain 提解释、wish_evidence 记证据
/wish status                     # 2 看判定：held / ambiguous / unresolved
```

判定 `held` 才交付；`ambiguous` 会把岔口抛回来；`unresolved` 不动手。

## 🧭 愿望是什么

愿望 = 一句**待解释的话**（an utterance to be explained）。

| 它**不是** | 为什么 |
| --- | --- |
| 不是目标 | 目标有固定完成判据、循环到达成；愿望不规定判据 |
| 不是假设 | 假设有真值；愿望没有——它既不能被证据支持，也不能被推翻 |
| 是事实 | 话确实这么说。只能追加更正，不能改写原话 |

四层不可合并：

```text
愿望（原话，无真值，不可判）
  → 候选解释 H1..Hn（命题，有真值，可判、可废止）
    → 每条解释的证据（命令 + rc + 产物）→ IN / OUT / UND
      → 交付：被外部证据支持的那条解释的产物
```

## 💬 命令

| 命令 | 作用 |
| --- | --- |
| `/wish` | 显示当前愿望、求解用原文、每条解释的标签与证据 |
| `/wish status` | 同上，另加模式、预算、续跑轮数（拒绝尾随参数） |
| `/wish [--tokens <budget>] <原话>` | 开始一段愿望：逐字登记原话，**立刻替换当前愿望并开工**（旧的标为被替换，留在账本） |
| `/wish amend <原话>` | 追加补充：两句都生效，拼成「求解用原文」 |
| `/wish pause`（别名 `off`） | 暂停：不再续跑，账本保留 |
| `/wish resume`（别名 `on`） | 恢复：续跑轮数清零重算 |
| `/wish clear`（别名 `stop`） | 清除当前愿望与待续跑，账本仍保留 |
| `/wish keep <一句约束>` | 记一条全局约束（不是愿望，同样可废止） |
| `/wish keeps` | 列出生效约束，按 `[1] [2]` 编号 |
| `/wish drop <第几条>` | 废止约束；也接受原文片段，但必须唯一命中 |

规则（与 pi-goal 对齐）：`--tokens` 写在原话之前，支持 `100k` / `1.5m`；
原话只 trim 两端，内部引号/换行/空格原样保留，上限 4000 字；
状态类命令（status/pause/resume/clear）拒绝尾随参数。

**为什么没有 `replace` / `void`**：用户只说自然语言。「这是补充还是改口」是语义判断，交给模型；
编号与 id 是给模型看的，不是给用户背的。改口走 `wish_amend({ supersedes })`。

## 🛠️ 工具

| 工具 | 作用 |
| --- | --- |
| `wish_record` | 逐字登记愿望，不解释、不执行 |
| `wish_explain` | 为某条愿望提一条候选解释；同一 `about` 不同 `value` 即互斥 |
| `wish_evidence` | 记一条证据，必须带命令与 rc；`self-report` 不算支持；解释不存在直接报错 |
| `wish_amend` | 追加一句；带 `supersedes`（编号或原文片段）表示改口 |
| `wish_confirm` | 原文变了之后旧解释变 `stale`；仍成立就用它重新绑定当前原文 |
| `wish_revise` | 撤回一条解释或证据，**必须带理由**，依赖它的结论自动失效 |
| `wish_status` | 读当前账本与判定 |
| `wish_deliver` | 交付 held 解释的产物；判定不是 held 就拒（自报完成不算） |

## ⚙️ 配置

与 `pi-goal.json` 同构，放在 `%USERPROFILE%\.pi\agent\pi-wish.json`（没有就用默认值，写坏了不崩）：

```json
{
  "retryUsageLimits": false,
  "defaultWaitDelayMs": 300000,
  "continuationLimits": { "automaticTurns": 200, "noProgressTurns": 6 },
  "requireArtifact": true
}
```

完整语义见 [docs/settings.md](./docs/settings.md)。要点：上限**真的会停**，到数自动转 `paused`；
`/wish resume` 会把轮数清零，否则一旦撞过上限，之后每次恢复都会立刻又撞。

## 🔒 安全与隐私

- **账本里有你的原话**：愿望逐字存在**当前会话的 entry** 里（`pi.appendEntry("wish-state", …)`），不在项目目录落文件，也不跨会话共享。
- **不外发**：插件本身不发任何网络请求；唯一的第三方是 npm 依赖 `@tuprolog/arg2p`（本地跑）。
- **全局约束**在 `~/.pi/agent/pi-wish/constraints.jsonl`（跨会话共享，因为约束约束的是「你这个人怎么干活」，不是某一次愿望）。
- **无凭据处理**：插件不读环境变量里的密钥，也不把它写进账本。

## 📊 状态栏

有 UI 时插件在状态栏留一行：`愿望 active · held 0 · und 1 · 300t · 轮 2`。
没愿望时清空。RPC / print 模式完全静默，不弹通知、不刷状态栏。

## 💰 预算与轮数

`/wish --tokens 500 <原话>` 只把预算记进 `mode`，**目前不计量也不中断**（见「未覆盖」）。
真正兜底的是 `automaticTurns`：到数就停，不看花了多少。

## 🔁 会话与 reload

账本存在**会话 entry**（`pi.appendEntry`），每条状态都带一个 16 位的**会话哈希**（`data.session`），所以：换会话看不到上一个会话的愿望；同一会话重载扩展接着看；一个会话里可以有多个愿望。哈希来自 `sessionManager.getSessionId()`，没有 session id 时按工作目录稳定兜底。
扩展被 reload 后不重放任何副作用——所有状态都在账本里，重放等价于重读文件。

## ✅ 怎么判定

| 判定 | 条件 | 模型该做什么 |
| --- | --- | --- |
| `held` | 站住的解释：一条，或多条彼此不互斥 | 交付它（们）的产物，附命令与 rc |
| `ambiguous` | 多条互斥解释同时站住，或互相攻击未决 | 不裁决，只推进无冲突部分，并问用户 |
| `unresolved` | 没有任何解释取得外部证据 | 不动手；先提解释或去取证 |

判定不是自评：把解释与证据编成 ASPIC+ 理论，交给 Arg2P 算 `labellings`（`in`/`out`/`und`）。
两条互斥解释各有一条支持规则时引擎给 `und` —— 这正是「同级冲突不把任何一方当成已证」。

## ⏳ 续跑与收场

只用 pi 的 `agent_before_settle` 一个入口（不自起定时器）。条件：`active` + 非 `held` + 未到上限 +
仍有进展。连续 `noProgressTurns` 轮没新证据就自动 `paused`。
细节见 [docs/continuation-lifecycle.md](./docs/continuation-lifecycle.md)。

## 🚧 受阻

愿望**没有「受阻」这个状态**，这是刻意的：愿望不可判，就不该有「它被卡住了」这种断言。

「缺外部前提」写在证据层：

- 命令跑了但 `rc` 非 0 → 记一条不算支持的证据，判定仍是 `unresolved`；
- 命令跑不了（外部环境缺东西）→ 同样记一条，理由写清缺哪一步；
- 真正要「停下等人」时，用 `wish_status` 把缺口列出来，交回给用户；判定不是 `held` 时 `wish_deliver` 会直接拒，不给「我自己觉得做完了」留后门。

## 🛑 中断与排队输入

- 按 Esc 中断时 `agent_before_settle` 会被跳过，插件干脆不被调用——不存在「中断后还硬续跑」。
- 中断不改账本：已写入的愿望、解释、证据都留着；重新说话时 `before_agent_start` 照常注入当前状态。
- 在模型正忙时输入的新话会进队列，等这一轮结束才处理；插件不提前消费它，也不把它当证据。

## 🖥️ RPC 模式（没有 TUI）

命令只改状态，**不返回文本**——pi 调 `await command.handler(args, ctx)` 时丢弃返回值，扩展改不了。
读状态用 `wish_status` 工具，或直接看账本。命令在 `ctx.hasUI` 为假时完全静默。

## 🤝 与 pi-goal 的区别

| | pi-goal | pi-wish-machine |
| --- | --- | --- |
| 语义单位 | 目标（objective） | 愿望（utterance） |
| 真值 | 目标有完成判据 | 愿望无真值、不可判 |
| 生命周期 | 循环直到完成 / 预算耗尽 | `held` 才交付；`ambiguous` 抛回；无新证据收场 |
| 完成判定 | 审计器 | 只认外部证据（命令 + rc + 产物） |
| 冲突 | 一个目标 | 多解释互斥 → 引擎给 `und`，不裁决 |
| 推理 | 自研审计 | 全交给 Arg2P（ASPIC+） |

用法（命令骨架、配置键、状态栏、docs 分工）刻意对齐；机制不照搬，因为语义不同。

## 🤝 与其他工作流共存

- 装在同一台机器上与其他扩展并存不冲突：状态栏用独立的 `wish` 键，不覆盖别人的。
- 不弹模态框、不抢焦点、不改 system prompt；无 UI 时完全静默。
- 不自己起模型调用、不起子进程、不起服务——续跑只借用 pi 的 `agent_before_settle`。
- 与 pi-goal 同时装也可以：那边管「目标必须达成」，这边管「愿望怎么解释」，两者各自读自己的账本。

## 🧠 插件是怎么工作的（机制）

```text
pi 进程
 ├─ 加载 package.json 的 pi.extensions → .pi/extensions/wish-machine/index.ts
 │    └─ export default (pi) => { 7 个工具 / 1 个命令族 / 2 个钩子 }
 ├─ 命令 /wish  → 只改账本状态（不执行、不调模型）
 ├─ 工具 wish_* → 模型读写账本，返回结构化文本
 └─ 钩子
      ├─ before_agent_start   每轮开始前注入定义/约束/账本（带指纹闸）
      └─ agent_before_settle  轮末决定 continue: true 还是收场
```

数据流：

```text
/wish <原话>            → 账本: wish{rootId,raw} + mode{active}
/wish amend <原话>      → 账本: wish{relation:refines}
wish_amend({supersedes})→ 账本: wish{relation:supersedes, corrects}
wish_explain            → 账本: explanation{wishId, basedOn=求解原文哈希}
wish_evidence           → 账本: evidence{kind, command, rc, artifact}
wish_status             → 读账本 → judge() → held / ambiguous / unresolved
wish_deliver            → 判定 held 才放行 → 写 deliver + 收场
```

判定这一步不含自研推理：`judge()` 把「解释 + 证据」编译成 ASPIC+ 理论，交给 Arg2P 算 `labellings`，
再把标签翻译回三种判定。

### 三个注入面

| 时机 | 内容 | 有界策略 |
| --- | --- | --- |
| `before_agent_start`（首轮） | 愿望定义 + 工具说明 | 只注入一次，账本里种 `briefing` 记住 |
| `before_agent_start`（之后每轮） | 生效约束 + 账本摘要 + 三行硬规则 | **指纹闸**：业务状态没变就不注入 |
| `agent_before_settle` | 「继续取证」的提示 + `continue: true` | 到上限或没有新事件就收场 |

### 为什么不破坏缓存

- 不碰 `systemPrompt` / `systemPromptOptions.sections`（改那个才会 cache miss），注入走 message。
- 返回的 message 是 persistent：每轮都加会越积越长，所以指纹只算**业务状态**，
  不算 `injection`/`settle`/`briefing`（否则注入本身改变账本 → 再注入，无限循环）。
- 实测连发 4 次：第一次注入 1166 字，第 2/3/4 次都返回 `undefined`。

## 🗂️ 包结构

```text
pi-wish-machine/
  .pi/extensions/wish-machine/index.ts   扩展壳：命令、工具、两个钩子
  lib/wish.mjs                           领域层：愿望/解释/证据的收敛与判定
  lib/arg2p-adapter.mjs                  领域 → ASPIC+ 翻译（唯一推理入口）
  lib/ledger.mjs                         append-only 账本 + 哈希链
  lib/constraint.mjs                     约束层（全局，可废止）
  lib/prompt.mjs                         注入提示词正本
  lib/config.mjs                         pi-wish.json 的读写与默认值
  lib/mode.mjs                           模式常量与当前模式
  skills/wish-machine/SKILL.md           模型的操作手册（含五个反例）
  docs/settings.md                       配置参考
  docs/managing-wishes.md                起止/暂停/恢复/清除/补充/改口
  docs/continuation-lifecycle.md         续跑与收场边界
  TIMELINE.md                            时间线、前驱、后继、待办
```

## 💡 用在哪

- 一句模糊的话（「帮我整理下」）→ 先摊成候选解释，再各自取证，别直接开工。
- 多人在同一件事上说法不同 → 互斥解释都有证据时判 `ambiguous`，把岔口摆出来。
- 长任务中途改口 → `amend` 追加，旧解释自动 `stale`，不用人记得回头改。
- 需要审计「为什么这么做」→ 账本每条结论都能追回命令与 rc。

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
用户直接说出来的愿望，你自己用 wish_record 登记——不要等用户打 /wish。
用户后面补一句、改口，你自己判断并用 wish_amend：只加条件就不带 supersedes，改主意才带（编号或原文片段）。
登记完就按流程往下走，不要停下来问「要不要开始」。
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
| token 预算 | `/wish --tokens N` 只记进 mode，不计量也不中断 | 预算到点不会自动停；靠 `automaticTurns` 兜底 |
| token 预算 | `/wish --tokens N` 只记进 mode，不计量也不中断 | 预算到点不会自动停；要靠 `automaticTurns` 兜底 |

## 复用声明

推理不自己写。论证、攻击、偏好、标签全部来自 **Arg2P**（ASPIC+ 的 Kotlin/JS 实现，MIT）：

```js
const g = Arg2p.of("f1 :=> d.\nf2 :=> -d.").graphs()[0];
// labellings: und:-d, und:d
```

本仓只做三件薄事：领域到 ASPIC+ 理论的翻译（`lib/arg2p-adapter.mjs`）、事件账本（`lib/ledger.mjs`）、pi 扩展壳（`.pi/extensions/wish-machine/index.ts`）。

## 🔎 关键词

`pi-package` · `pi` · `coding-agent` · `defeasible` · `wish` · `aspic` · `argumentation` · `belief-revision`

## 许可

MIT。
