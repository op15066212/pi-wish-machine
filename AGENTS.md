# AGENTS.md

## 这个仓是什么

一个 pi 扩展：把用户的愿望记成账本，由 Arg2P（ASPIC+）判定该交付哪一条解释。

## 三条不许破的约定

1. **愿望不可判。** 任何代码都不得给 wish 打真值、不得用证据"推翻愿望"。可推翻的只有 explanation。
2. **推理不自己写。** 论证/攻击/偏好/标签一律走 \`@tuprolog/arg2p\`。这个仓里出现自造的推理引擎就是缺陷。
3. **自报不算证据。** \`kind=self-report\` 永远不进 ASPIC+ 理论；只有 \`external\` + \`rc=0\` 能支持解释。

## 改完跑什么

\`\`\`sh
npm test                      # 运行 test/ 中的全部用例，必须全绿
npm run load                  # 扩展能否被 pi 加载
\`\`\`

## 文件职责

| 文件 | 职责 |
| --- | --- |
| \`lib/prompt.mjs\` | 注入提示词正本（README 与 index.ts 都读它，不许各写一份） |
| \`lib/arg2p-adapter.mjs\` | 领域 → ASPIC+ 理论的翻译，唯一的推理入口 |
| \`lib/wish.mjs\` | 愿望/解释/证据的领域判定 |
| \`lib/ledger.mjs\` | append-only 事件账本 + 哈希链 |
| \`.pi/extensions/wish-machine/index.ts\` | pi 扩展壳：命令、工具、两个钩子 |

## 加功能前先问

- 这件事能不能交给 Arg2P？能就别自己算。
- 这个判定能不能被命令证伪？不能就别加。
