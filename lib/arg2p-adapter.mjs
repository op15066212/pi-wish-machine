// 唯一推理引擎：Arg2P（ASPIC+ 结构化论证，npm @tuprolog/arg2p，MIT）。
// 本文件只做「领域 → ASPIC+ 理论」的翻译，不实现任何推理。
import { createHash } from "node:crypto";
import { Arg2p } from "@tuprolog/arg2p";

const arr = (l) => (l && l.asJsReadonlyArrayView ? l.asJsReadonlyArrayView() : l ?? []);
const str = (x) => (x == null ? "" : x.toString());
// 符号名给 ASPIC+ 用：只留 ASCII 词字符。超长时截断 + 哈希后缀，避免两个不同 id 截断后撞名。
const sym = (s) => {
  const clean = String(s).replace(/[^A-Za-z0-9_]/g, "_");
  if (clean.length <= 40) return clean;
  return clean.slice(0, 31) + "_" + createHash("sha256").update(String(s), "utf8").digest("hex").slice(0, 8);
};

export const headOf = (explanationId) => "h_" + sym(explanationId);

// 只有「外部证据 + rc=0」能成为支持规则；自报证据永不进理论（元理论第 5 条）。
export function toTheory({ explanations, evidence, excludes = [] }) {
  const byId = new Map(explanations.map((x) => [x.id, x]));
  const supported = new Map();
  const lines = [];
  for (const ev of evidence) {
    if (ev.kind !== "external") continue;
    if (ev.rc !== 0) continue;
    const ex = byId.get(ev.explanationId);
    if (!ex) continue;
    const h = headOf(ex.id);
    lines.push("ev_" + sym(ev.id) + " :=> " + h + ".");
    if (!supported.has(h)) supported.set(h, []);
    supported.get(h).push(ev.id);
  }
  for (const [a, b] of excludes) {
    const ha = headOf(a);
    const hb = headOf(b);
    if (supported.has(ha) && supported.has(hb)) {
      lines.push("x_" + sym(a) + "_over_" + sym(b) + " :=> -" + hb + ".");
      lines.push("x_" + sym(b) + "_over_" + sym(a) + " :=> -" + ha + ".");
    }
  }
  return { theory: lines.join("\n"), supported };
}

// 唯一入口：把理论文本交给 Arg2P，拿回每个论证的标签。
// 为什么单独一个函数（修）：这一段原先是裸语句，缺函数头——
// 文件被拼接时丢了 evaluate 的签名，于是 return 落在函数外，整个模块 SyntaxError，
// 17 个扩展测试全红。补回签名即可，逻辑一行未改。
export function evaluate(theory) {
  if (!theory.trim()) return { labels: new Map(), arguments: 0, attacks: 0, engine: "arg2p", empty: true };
  const graphs = Arg2p.of(theory).graphs();
  // 只用第一个图，但要确认只有一个：多分支时静默取 first 会漏掉别的分支的标签。
  if (graphs.length !== 1) {
    throw new Error("Arg2P 返回了 " + graphs.length + " 个图；本适配器只处理单分支。请附理论原文报 issue。");
  }
  const g = graphs[0];
  const labels = new Map();
  for (const l of arr(g.labellingsList)) {
    const raw = str(l.argument && l.argument.conclusion).replace(/^-\s*/, "-");
    labels.set(raw, str(l.label));
  }
  return { labels, arguments: arr(g.argumentsList).length, attacks: arr(g.attacksList).length, engine: "arg2p", empty: false };
}

export function labelFor(result, explanationId) {
  const h = headOf(explanationId);
  const own = result.labels.get(h) ?? "none";
  const negated = result.labels.get("-" + h) === "in";
  // 自己的标签优先；被判 und 但反面成立时算 out。写成一行三元会把优先级搞错（曾如此）。
  if (negated) return own === "in" ? "und" : "out";
  return own;
}
