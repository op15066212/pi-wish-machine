# 管理愿望

[回 README](../README.md)

## 开始、补充、改口

```text
/wish 帮我把桌面整理一下              # 开始：逐字登记原话，不执行
/wish amend 只动图片和文档            # 补充：两句都生效，拼成「求解用原文」
/wish --tokens 500 帮我把桌面整理一下  # 带预算
```

- 原话只 trim 两端，内部的引号、换行、空格原样保存；上限 4000 字（长内容请写进文件，愿望里指向它）。
- **补充（refines）** 是默认：旧话继续生效。
- **改口（supersedes）** 由模型调用 `wish_amend({ raw, supersedes })`：`supersedes` 传账本里显示的编号（`1`、`2`）
  或原文片段（`"整理桌面"`）。被取代那句退出「求解用原文」，但**仍留在账本里可查**。
- 为什么命令里没有 `replace` / `void`：用户只说自然语言，判断「这是补充还是改口」是语义判断，交给模型；
  序号和 id 是给模型看的，不是给用户背的。

## 暂停、恢复、清除

```text
/wish pause   (别名 /wish off)   # 暂停：不再续跑，账本保留
/wish resume  (别名 /wish on)    # 恢复：续跑轮数从 0 重新算
/wish clear   (别名 /wish stop)  # 清除：当前愿望与待续跑清掉，账本仍保留
```

这几条都**拒绝尾随参数**（`/goal status foo` 那种会让用户以为改了什么）。
没有活跃愿望时 pause/resume 给警告，不假装成功。

## 约束（不是愿望，也是证据）

```text
/wish keep 别动 C 盘      # 记一条全局约束
/wish keeps               # 列出生效的，按 [1] [2] 编号
/wish drop 1              # 按编号废止；也接受原文片段，但必须唯一命中
```

约束存在 `~/.pi/agent/pi-wish/constraints.jsonl`（全局，不按目录），同一句不会重复记。
每轮以 `<wish-constraints>` 块注入，只列生效的。

## 看账本

```text
/wish            # 当前愿望 + 求解用原文 + 每条解释的标签与证据
/wish status     # 同上，另加模式、预算、续跑轮数
```

账本存在**当前会话的 entry**（`pi.appendEntry("wish-state", { events })`），append-only 带哈希链；改任何一条都会报出第几行对不上。会话之间不共享；一个会话里可以有多个愿望。

## 从旧版本迁移

早期版本用过 `/wish edit`、`/wish replace <序号>`、`/wish void <序号>`。都已移除：

- `edit` 语义错（原话不能编辑，只能追加）→ `amend`
- `replace` / `void` 要用户背序号 → 交给模型的 `wish_amend({supersedes})`

账本格式向后兼容：旧事件不需要迁移，缺 `relation` 的按 `refines` 处理。
