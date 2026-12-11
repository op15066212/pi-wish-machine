---
name: wish-machine
description: 用户给一句愿望时使用。愿望是一句待解释的话，不是目标也不是假设；先用 wish_explain 提出候选解释，再用 wish_evidence 记外部证据，最后由 ASPIC+ 引擎判定 held / ambiguous / unresolved，只交付 held 那条解释的产物。
---

# 愿望机（pi-wish-machine）

## 愿望是什么

**愿望 = 一句待解释的话**（an utterance to be explained）。

| 它**不是** | 为什么 |
| --- | --- |
| 不是目标 | 目标有固定完成判据、循环到达成；愿望不规定判据 |
| 不是假设 | 假设有真值、可被证据推翻；愿望没有真值，证据碰不到它 |
| 是事实 | 话确实这么说；只能追加更正，不能改写原话 |

所以：**能被推翻的从来不是愿望，是从愿望里读出来的解释。**

## 四层，不能合并

```text
愿望（原话，无真值，不可判）
  → 候选解释 H1..Hn（命题，有真值，可判、可废止）
    → 每条解释的证据（命令 + rc + 产物）→ IN / OUT / UND
      → 交付：被外部证据支持的那条解释的产物
```

只有第三层的证据能改变第二层的判定；第一层永远是原话。

## 什么时候用

用户给了一句含糊或过宽的话，而你没有把握它指的是哪件事时：

1. `wish_record` 存原话（逐字，不改写）
2. `wish_explain` 提出 1..n 条候选解释；互斥的用同一个 `about` 配不同 `value`
3. 对每条解释 `wish_evidence` 记证据：`kind=external`、真实命令、真实 rc、产物路径
4. `wish_status` 看判定
5. 只有 `held` 才交付；`ambiguous` 把岔口抛给用户；`unresolved` 先别动手

## 判定含义

| 判定 | 含义 | 你该做什么 |
| --- | --- | --- |
| `held` | 站住的解释：一条，或多条彼此不互斥 | 交付它（们）的产物，附命令与 rc |
| `ambiguous` | 多条互斥解释同时站住，或攻击未决 | 不裁决，只推进无冲突部分，并问用户 |
| `unresolved` | 没有任何解释取得外部证据 | 不动手；提解释或去取证 |

## 反例（都是错的）

- 把愿望当成目标：「用户想整理桌面」→ 直接开工。错：先问「整理」指什么。
- 把愿望当成假设：「愿望是『整理桌面』，已被证伪」。错：愿望不可证伪，被证伪的是解释。
- 用自报当证据：`kind=self-report`。错：它永远不进论证，判定仍是 unresolved。
- 两条互斥解释都有证据，却挑一条干。错：这是 ambiguous，要问用户。
- 改原话让它更好看。错：只能追加更正。

## 命令

- `/wish <原话>` 登记愿望；`/wish status` 看账本；`/wish amend <原话>` 补充一句。
- `/wish pause`（别名 `off`）、`/wish resume`（别名 `on`）、`/wish clear`（别名 `stop`）。
- `/wish keep <一句约束>` / `/wish keeps` / `/wish drop <第几条>`：约束不是愿望，同样可废止。
- 工具：`wish_record`、`wish_explain`、`wish_evidence`、`wish_status`、`wish_revise`、`wish_amend`（改口时带 `supersedes`）、`wish_confirm`（原文变后重新确认旧解释）。

- `/wish <原话>` 登记愿望；不带参数显示当前账本。
- 账本在 `.pi/wish-machine/state.jsonl`，append-only 带哈希链；改动任何一条都会在 `wish_status` 里报出来。
