// 约束层：用户随口说的一句不是愿望、但必须遵守的话（「别动 C 盘」「用中文」），
// 也是证据、也可废止。存全局（不按 cwd），因为它们管的是「我这个人怎么干活」。
// 收敛复用与愿望同一套规则：relation=refines 并存，relation=supersedes 废止被指向的那条。
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pureWish } from "./wish.mjs";

export function constraintsPath(agentDir) {
  return join(agentDir, "pi-wish", "constraints.jsonl");
}

export function readConstraints(agentDir) {
  const file = constraintsPath(agentDir);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l, i) => {
      try {
        return JSON.parse(l);
      } catch {
        throw new Error("constraints 第 " + (i + 1) + " 行不是合法 JSON");
      }
    });
}

export function addConstraint(agentDir, { id, raw, relation = "refines", corrects = null, at }) {
  const file = constraintsPath(agentDir);
  // 同一句话已经生效就别再记一遍：用户不会期待「别动 C 盘」出现三次。
  if (relation === "refines") {
    const { effective } = effectiveConstraints(agentDir);
    const same = effective.find((c) => c.raw === raw);
    if (same) return { ...same, deduped: true };
  }
  mkdirSync(dirname(file), { recursive: true });
  const rec = { id, rootId: id, raw, relation, corrects, at: at ?? new Date().toISOString() };
  appendFileSync(file, JSON.stringify(rec) + "\n", "utf8");
  return rec;
}

// 当前生效的约束：与愿望同一个收敛函数，谁被 supersede 谁退出。
export function effectiveConstraints(agentDir) {
  const all = readConstraints(agentDir);
  const { pure, revoked } = pureWish(all);
  // supersedes 记录是「废止指令」，不是约束本身，不进生效列表。
  const effective = pure.filter((c) => c.relation !== "supersedes");
  return { all, effective, revoked };
}

export function constraintBlock(agentDir, limit = 12) {
  const { effective } = effectiveConstraints(agentDir);
  if (!effective.length) return "";
  const lines = effective.slice(-limit).map((c, i) => "  [" + (i + 1) + "] " + c.raw);
  return ["<wish-constraints>", "用户说过、当前仍生效的约束（都可被后来说的话废止）：", ...lines, "</wish-constraints>"].join("\n");
}
