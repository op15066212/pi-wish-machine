# 时间线、前驱、后继、待办

> 这份文件回答四个问题：这条线从哪来（前驱）、到哪去（后继）、还差什么（待办）、什么时候做了什么（时间线）。
> 数据来自各仓 `git log`（命令写在文末，可复跑）。

## 一、时间线（四仓，按开始时间排）

| 仓 | 起止 | 提交 | 跟踪文件 | 它解决什么 |
| --- | --- | ---: | ---: | --- |
| `chat-workspace/wish-machine` | 2026-11-07 ~ 12-11 | 449 | 112 | Python 引擎：DeLP / Dung / AGM / TMS 四条主线的可跑实现 + 147 项测试 + Lean 证明 |
| `projects/pi-wish-commit` | 2026-12-08 ~ 12-09 | 4 | 10 | 愿望 → 承诺：LangGraph 执行骨架 + ASP 非单调决策 + BDI |
| `projects/pi-wish-three-layer` | 2026-12-09 ~ 12-10 | 6 | 6 | 三层骨架：意图层按可废止推断、撤回项整条进 deadLetter |
| `projects/pi-wish-machine` | 2026-12-10 ~ 12-11 | 19 | 19 | **本仓**：把上面三条收成 pi 扩展（愿望=待解释的话） |

关键转折：

1. **11-07 起**：先把「可废止推理」在本机做成能跑的东西（Python，449 个提交里大部分是判据与事故修复）。
2. **12-08**：试着把愿望接到"承诺"，发现"目标/承诺"这个语义会把愿望变成不可废止的东西 —— 这一步的价值是反证。
3. **12-09**：抽出三层（愿望 / 解释 / 承诺），并让意图推断本身可废止。
4. **12-10**：装进 pi，语义定死为 **愿望 = 一句待解释的话**，解释才是命题，证据只认 `external + rc=0`。

## 二、前驱（谁必须先存在）

| 本仓的哪一块 | 前驱 | 为什么离不开 |
| --- | --- | --- |
| 判定语义 | `wish-machine` 的 `asp_bdi/` | 四条主线的正确性靠它的 147 项测试钉住；插件只做翻译 |
| 「愿望不能当目标」的结论 | `pi-wish-commit` | 那里把愿望当承诺跑过一遍，证明会丢掉可废止性 |
| 解释的层层残留与撤回 | `pi-wish-three-layer` | `deadLetter` / `interpret` 的设计被 `wish_revise` 与 `stale` 继承 |

## 三、后继（谁依赖本仓）

| 依赖方 | 依赖什么 | 位置 |
| --- | --- | --- |
| pi 扩展加载器 | `package.json` 的 `pi.extensions` / `pi.skills` | `~/.pi/agent/settings.json` 的 `packages` 已指向本仓 |
| 愿望机制的注入面 | `lib/prompt.mjs` 的 `DEFINITION`（每轮注入的提示词正本） | `before_agent_start` |
| 全局约束 | `lib/constraint.mjs` 写的 `~/.pi/agent/pi-wish/constraints.jsonl` | `/wish keep` 写、每轮注入 `<wish-constraints>` |

**没有下游仓依赖它**（本仓是新仓），所以改它不牵连别的仓库 —— 这是刻意保持的：插件只管"怎么判"，不管"判什么"。

## 四、待办（诚实清单）

### 已在 README「未覆盖」里写明

| 待办 | 现状 | 要做的话从哪下手 |
| --- | --- | --- |
| 独立的 TMS 理由维护 | 每次判定重建 ASPIC+ 理论 | 把 `wish-machine` 的 `memory.py`（ltms）接成常驻图 |
| AGM 的 minimality / recovery | 只做「撤回 + 级联重算」 | `revise.py` 已有 success/cascade，缺最小性判据 |
| 标准 Dung extension | 只有 Arg2P 的 grounded 式标签 | Arg2P 支持 `graphExtension` flag，可切 preferred/stable |
| npm 发布 | 只能本地路径安装 | `npm publish`（包名 `pi-wish-machine` 未占用） |
| token 预算 | `--tokens N` 只记录 | 在 `agent_before_settle` 里累加 usage 比对 |
| 多会话共享账本 | 按 cwd 落在 `.pi/wish-machine/` | 挪到 agentDir 按项目名分桶 |

### 评审发现、但故意不做的

| 事项 | 为什么不做 |
| --- | --- |
| 给 `wish_status` 加交互面板 | 使用者用 RPC/print，没有 TUI；命令只改状态、不假装返回文本 |
| 把 `explanation.text` 送进 ASPIC+ 当命题 | 会让中文句子进 Prolog 语法；现在只送 id 派生的符号，文本只存账本 |
| 自动判断「这句是补充还是改口」 | 语义判断交给模型（`wish_amend` 的 `supersedes`），代码不猜 |

## 五、前驱仓的审查结果（2026-12-11）

审查不只看了本仓。前两个前驱仓也逐文件过了一遍，都修了：

| 仓 | 问题 | 修法 | commit |
| --- | --- | --- | --- |
| `pi-wish-three-layer` | `meta` 愿望永不撤回 —— 与「所有话都可废止」直接冲突 | 取消豁免，与普通愿望同一套规则；改掉固化旧结论的测试并留痕 | `e88c92e` |
| `pi-wish-three-layer` | 规则抛错被当成「未命中」，静默放行 | 改成第三种结果 `unknown`（未验证） | `e88c92e` |
| `pi-wish-three-layer` | `hasWitness` 只认退出码 0/1 | 放宽到任意非负整数 | `e88c92e` |
| `pi-wish-three-layer` | `deadLetter.supersededBy` 恒为 null | 填本次被谁替代 | `e88c92e` |
| `pi-wish-commit` | `conflicts` 缺字段时 `.includes` 直接抛错（实测复现） | 归一成空数组 | `52a2449` |
| `pi-wish-commit` | `cost` 缺失被当 0，静默放行超预算愿望 | 显式 `?? 0` 并写进理由 | `52a2449` |

两仓测试现状：`pi-wish-three-layer` 26/26、`pi-wish-commit` 11/11。

## 五、复跑这些数字

```sh
for d in ~/projects/pi-wish-commit ~/projects/pi-wish-three-layer \
         ~/AppData/Roaming/PiDeck/chat-workspace/wish-machine \
         ~/projects/pi-wish-machine; do
  n=$(basename "$d")
  first=$(git -C "$d" log --reverse --pretty='%ad' --date=short | head -1)
  last=$(git -C "$d" log -1 --pretty='%ad' --date=short)
  c=$(git -C "$d" rev-list --count HEAD)
  f=$(git -C "$d" ls-files | wc -l)
  echo "$n | $first~$last | $c commits | $f files"
done
```
