# 配置参考

[回 README](../README.md)

## 文件位置

```text
Windows:  %USERPROFILE%\.pi\agent\pi-wish.json
macOS/Linux: ~/.pi/agent/pi-wish.json
```

没有这个文件就用默认值；写坏了不崩，报 `invalid` 并继续用默认值。
写入是原子的（先写 `.tmp` 再 rename）。

## 全部键

```json
{
  "retryUsageLimits": false,
  "defaultWaitDelayMs": 300000,
  "continuationLimits": {
    "automaticTurns": 200,
    "noProgressTurns": 6
  },
  "requireArtifact": true
}
```

| 键 | 类型 | 默认 | 管什么 |
| --- | --- | --- | --- |
| `continuationLimits.automaticTurns` | 整数或 `null` | `200` | 一段愿望最多自动续跑几轮；到数转 `paused`。`null` = 不限 |
| `continuationLimits.noProgressTurns` | 整数或 `null` | `6` | 连续几轮没有新愿望/解释/证据就收场 |
| `defaultWaitDelayMs` | 整数 | `300000` | 等待下一次唤醒的默认间隔（5 分钟） |
| `requireArtifact` | 布尔 | `true` | 外部证据是否应带产物路径（提示用，不阻断） |
| `retryUsageLimits` | 布尔 | `false` | 用量上限命中后是否重试 |

## 上限的语义

上限是**真的会停**，不是装饰：

- `automaticTurns` 到数 → 写一条 `mode: paused`，不再续跑；
- `noProgressTurns` 到数 → 同样转 `paused`；
- `/wish resume` 会把轮数清零（算新的一段），否则一旦到过上限，之后每次恢复都会立刻又到上限。

测试里钉住了：连续 8 次无新事件，第 6 次起不再续跑，账本最后一条 `mode` 是 `paused`。

## 与 pi-goal 配置的关系

结构对齐 `pi-goal.json`（`retryUsageLimits` / `defaultWaitDelayMs` / `continuationLimits`），
少了 `rpc.enabled`（本插件不自己起 RPC 服务），多了 `requireArtifact`。

## 加载与兼容

- 文件缺失或不可解析 → 用默认值，不阻断插件加载。
- 未知键被忽略（不会因为多写一个键就报错）。
- 已知键类型不对（例如 `automaticTurns` 给字符串）→ 回落默认值。
