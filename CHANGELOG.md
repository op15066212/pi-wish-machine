# 变更记录

## 0.5.0 — 对齐 pi-goal：补交付裁决工具

遍历 pi-goal 的机制逐条对照，量出来的差：

| 项 | pi-goal | 我们（改前） |
| --- | --- | --- |
| 显式裁决工具 | `goal_complete` / `goal_blocked` / `goal_wait`（源码出现 28 处） | 0 处——只有 `wish_status`，收场靠自然语言 |
| 生命周期 hook | 16 个 | 2 个（`before_agent_start` 注入、`agent_before_settle` 续跑） |

改：

- **新增 `wish_deliver`**，对应 `goal_complete`。核心照搬它「不满足前置条件就拒」的结构，但前置条件换成我们的语义：**引擎判定 `held` 才放行**。判定是 `unresolved` 时调用直接拒（`isError`），理由是当前判定与计数；自报完成没有入口。通过后写 `deliver` 事件（含 held 解释 id 与交付说明）并把 mode 清成 cleared，第二次调用会被拒。
- **`wishId` 防旧轮次**：`goal_complete` 用 goal_id 挡住过期调用，同理 `wish_deliver` 传了不匹配的 id 就拒。
- **新增 `session_start` hook**：重启 pi 之后把状态栏接上，否则一直是空的，看着像扩展没加载。
- **没抄的 hook**：pi-goal 那 16 个里有相当一部分是它自身复杂度带来的（settings 面板、compaction、model_select、tool_call 预算拦截）。我们的 2 个各司其职，为对齐计数而硬塞 hook 只会增加维护面，所以不抄——这是设计差异，不是缺口。
- **愿望 id 出现在账本上**：之前当前愿望不显示 id，提解释时只能抓到一个历史愿望的 id 绑上去，于是出现「判定 held 但界面写解释：无」。现在当前愿望带 id 显示，绑到别的愿望上的解释也会单独点名，不再静默丢弃。

测试 39 项：新增 `wish_deliver` 的拒绝/放行路径（自报被拒、自报+外部证据才放行、交付后不可重复交付）。

## 0.4.2 — 修「用了 /wish 不开始」

根因：开工消息用了 `deliverAs: "followUp"`。followUp 的语义是「排在当前这一轮后面」，而命令 handler 跑完时已经没有轮次可等，消息就躺在队列里不动。不传 `deliverAs` 才会真的起一轮。

实测（真实 pi 运行时，同一仓库）：

| 方式 | 结果 |
| --- | --- |
| 默认（不传 deliverAs） | 起一轮：system → user → assistant → toolResult |
| `steer` | 起一轮：有 assistant |
| `followUp` | 消息进队列，模型始终不动（超时） |

改后 `/wish <原话>` 的行为：登记 → 通知一行摘要 → 立刻开工（模型自己提解释、自己取证）。

## 0.4.1 — 界面收口；两个账本可见性 bug

- **界面按列宽收口**：中文按 2 列计算（`displayWidth`），原话、解释、已废止行都走 `brief()` 截断。账本整屏最宽行从 120 列降到 73 列，固定宽终端不再折行糊成一片。原话全文仍逐字存在账本里，只是界面截断并注明「原文 N 列，界面已截断」。
- **状态栏去重**：原来是「held · held 1」，现在是「held 1」；并前置愿望摘要，一眼知道在看哪个愿望。
- **通知只一行**：`/wish` 登记后只提示「已开始 · 「原话前 24 列」」，不再把下一步流程整段塞进通知（流程写在注入提示词里）。
- **修 bug（解释一提出就 stale）**：`currentHashes` 按 `rootId` 建索引，而 `wish_explain` 用 `wishId` 去取，取不到就把 `basedOn` 记成 null，于是任何解释刚提出就被判 stale，判定永远 unresolved。现在两种 id 都能解析到同一版原文。
- **修 bug（解释看不见）**：`wish_explain` 的 `wishId` 改为可选，缺省自动绑定当前活跃愿望；否则会落一条谁也看不到的孤立解释，界面显示「解释：无」而判定却是 held。

## 0.4.0 — 登记完就开工；/wish 直接替换；模型主动登记

- **开工**：`/wish <原话>` 登记后用 `pi.sendUserMessage(prompt, { deliverAs: "followUp" })` 立刻推动流程（pi-goal 启动/续跑用的同一个入口），不再等用户催第二句。
- **替换**：`/wish` 像 `/goal` 一样直接替换当前愿望。旧的留在账本里，标成「已被 <新 id> 替换」，不再参与判定。
- **主动登记**：注入提示词写明——用户在对话里直接说出愿望，模型自己调 `wish_record`；后面补一句/改口，自己判断后调 `wish_amend`（只加条件不带 supersedes，改主意才带）。不需要用户打命令。
- 新增测试：`/wish` 替换语义、kickoff 消息。

## 0.3.0 — 状态改存会话 entry

- 存储换成会话 entry：`pi.appendEntry("wish-state", { session, events })`，读取走 `ctx.sessionManager.getBranch()`。不再落项目文件，不再自己算哈希目录（删掉了 `lib/session.mjs`）。
- 每条状态带 16 位**会话哈希**（`data.session`）：一个会话一个哈希，审计时能直接说出账本属于哪个会话。
- 会话之间不共享愿望；**一个会话里可以有多个愿望**（不强制替换）。
- 测试改成同一套 fake pi（`appendEntry` + `getBranch`），新增一条会话哈希不可混淆的测试。

## 0.2.0 — 用法对齐 pi-goal

- 命令参数规则：`--tokens` 写在原话之前，支持 `100k` / `1.5m`；原话只 trim 两端，内部换行与引号原样保留；上限 4000 字。
- 状态类命令（`status` / `pause` / `resume` / `clear`）拒绝尾随参数，避免「以为改了其实没改」。
- 状态栏：有 UI 时显示 `愿望 active · held 0 · und 1 · 300t · 轮 2`；无 UI 完全静默。
- 新增 `docs/settings.md`、`docs/managing-wishes.md`、`docs/continuation-lifecycle.md`。
- README 按 23 章重排（命令、工具、配置、状态栏、预算、会话、判定、续跑、RPC、与 pi-goal 的区别、包结构等）。
- 新增 4 条用法测试（`--tokens` 写法、trim 规则、4000 字上限、拒绝尾随参数）。

## 0.1.0 — 首个可用版本

- 愿望 = 待解释的话；四层：愿望 → 候选解释 → 证据（命令 + rc + 产物）→ 交付 `held` 那条。
- 判定交给 Arg2P（ASPIC+），不自己写推理。
- append-only 账本 + 哈希链；`wish_revise` 撤回带理由并级联。
- 无人值守：`agent_before_settle` 续跑，连续无新证据自动收场。
- 注入面：首轮注入定义，之后每轮注入约束 + 账本摘要 + 三行硬规则，带指纹闸。
