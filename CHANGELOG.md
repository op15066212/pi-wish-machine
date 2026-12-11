# 变更记录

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
