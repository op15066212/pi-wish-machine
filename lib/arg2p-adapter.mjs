// 唯一推理引擎：Arg2P（ASPIC+ 结构化论证，npm @tuprolog/arg2p，MIT）。
// 本文件只做「领域 → ASPIC+ 理论」的翻译，不实现任何推理。
import { Arg2p } from "@tuprolog/arg2p";

const arr = (l) => (l && l.asJsReadonlyArrayView ? l.asJsReadonlyArrayView() : l ?? []);
const str = (x) => (x == null ? "" : x.toString());
const sym = (s) => String(s).replace(/[^A-Za-z0-9_]/g, "_").slice(0, 48);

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

export function evaluate(theory) {
  if (!theory.trim()) return { labels: new Map(), arguments: 0, attacks: 0, engine: "arg2p", empty: true };
  const g = Arg2p.of(theory).graphs()[0];
  const labels = new Map();
  for (const l of arr(g.labellingsList)) {
    const raw = str(l.argument && l.argument.conclusion).replace(/^-\s*/, "-");
    labels.set(raw, str(l.label));
  }
  return { labels, arguments: arr(g.argumentsList).length, attacks: arr(g.attacksList).length, engine: "arg2p", empty: false };
}

export function labelFor(result, explanationId) {
  const h = headOf(explanationId);
  return result.labels.get(h) ?? result.labels.get("-" + h) === "in" ? "out" : result.labels.get(h) ?? "none";
}
