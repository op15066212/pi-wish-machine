# 续跑生命周期与边界

[回 README](../README.md)

## 唯一的续跑入口

pi 暴露 `agent_before_settle`：它在一次低层 agent 运行即将结束时触发，扩展可以返回 `continue: true`
请求「再做一轮」。本插件只用这一个入口，没有自己起定时器、没有在 `agent_settled` 里重新发消息。

这也意味着：**一个空闲检查不等于保留了一次续跑**。别的扩展可能在这两次之间开始工作。

## 什么时候续跑

```text
mode 必须是 active        → paused / cleared / 从未开始：不续跑
判定不能是 held            → 已经站住：交给模型交付，不续跑
automaticTurns 未到上限    → 到数：不续跑
noProgressTurns 未到连续上限 → 到数：不续跑并自动转 paused
```

「进展」只算这三类事件：`wish`、`explanation`、`evidence`。
`injection`、`settle`、`briefing` 这类记账事件不算——否则插件自己的记账会让它永远「有进展」。

## 收场

连续 `noProgressTurns`（默认 6）次 settle 没有新事件时：

1. 写一条 `mode: paused`，轮数一并落盘；
2. 不再请求续跑；
3. 判定保持当时的状态（通常是 `unresolved` 或 `ambiguous`），账本里可查。

这不是失败，是**有界**：愿望可以随时换一句继续，不需要无限烧 token。

## 与 pi-goal 的差别

pi-goal 的续跑由 `agent_settled` 派发器发起（它要处理队列、恢复、取消）。
本插件语义上没有「必须达成」的目标，所以不需要那套派发器：`agent_before_settle` 一个钩子就够，
收场条件是「没有新证据」而不是「目标未完成」。

## 打断

用户按 Esc 中断时 `agent_before_settle` 会被跳过，插件不会被调用，也就不存在「中断后还硬续跑」。
下次用户说话时 `before_agent_start` 照常注入当前账本。
