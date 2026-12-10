// 领域层：愿望是待解释的证据；解释是命题；证据决定解释的 IN/OUT；交付取被外部证据支持的解释。
import { evaluate, headOf, toTheory } from "./arg2p-adapter.mjs";

export const VERDICT = {
  HELD: "held",
  AMBIGUOUS: "ambiguous",
  UNRESOLVED: "unresolved",
};


// 求解用的唯一原文：把当前生效的原话逐字拼起来，当作一条整体，交给后面的解释与证据去解。
// 拼接不改字：每句原样，句间用换行分开；这条拼接串就是「一个愿望」。
export function resolveText(pureWishes) {
  return pureWishes.map((w) => w.raw).join("\n");
}
// 愿望是持续的过程：用户随时补充或改口。同一个 rootId 下的多条原话，都是关于同一个愿望的证据；
// 解释挂在 rootId 上，不挂在某一句上——新加一句话不会让旧解释失效，只会让模型判断要不要改解释。

// 追加的可废止收敛：新话可以「取代」旧话（relation=supersedes 且 corrects 指向它）。
// 被取代的话退出「纯净愿望」，但仍留在账本里可查——原话不删，只是不再生效。
// 这是显式的取代链，不是又写一个推理引擎：每条废止都能追到 corrects 与 relation 两个字段。
export function pureWish(wishes) {
  const byId = new Map(wishes.map((w) => [w.id, w]));
  const revoked = new Set();
  for (const w of wishes) {
    if (w.relation === "supersedes" && w.corrects && byId.has(w.corrects)) revoked.add(w.corrects);
  }
  // 传递：A 被 B 取代、B 又被 C 取代，则 A 与 B 都不在纯净愿望里。
  let changed = true;
  while (changed) {
    changed = false;
    for (const w of wishes) {
      if (revoked.has(w.id) && w.corrects && !revoked.has(w.corrects) && w.relation === "supersedes") {
        revoked.add(w.corrects);
        changed = true;
      }
    }
  }
  return {
    pure: wishes.filter((w) => !revoked.has(w.id)),
    revoked: wishes.filter((w) => revoked.has(w.id)),
    byId,
  };
}
export function roots(wishes) {
  const byRoot = new Map();
  for (const w of wishes) {
    const key = w.rootId ?? w.id;
    if (!byRoot.has(key)) byRoot.set(key, { rootId: key, raws: [] });
    byRoot.get(key).raws.push({ id: w.id, raw: w.raw, at: w.at, corrects: w.corrects ?? null });
  }
  for (const r of byRoot.values()) r.raws.sort((a, b) => (a.at < b.at ? -1 : 1));
  return [...byRoot.values()].sort((a, b) => (a.raws[0].at < b.raws[0].at ? -1 : 1));
}
export function reduce(events) {
  const out = { wishes: [], explanations: [], evidence: [], revisions: [] };
  for (const e of events) {
    if (e.kind === "wish") out.wishes.push(e.payload);
    else if (e.kind === "explanation") out.explanations.push(e.payload);
    else if (e.kind === "evidence") out.evidence.push(e.payload);
    else if (e.kind === "revision") out.revisions.push(e.payload);
  }
  const revoked = new Set(out.revisions.map((r) => r.targetId));
  out.explanations = out.explanations.filter((x) => !revoked.has(x.id));
  out.evidence = out.evidence.filter((x) => !revoked.has(x.id));
  return out;
}

// 互斥：同一愿望下、指同一件事但取值不同的两条解释，不能同时成立。
export function excludesOf(explanations) {
  const pairs = [];
  for (let i = 0; i < explanations.length; i += 1) {
    for (let j = i + 1; j < explanations.length; j += 1) {
      const a = explanations[i];
      const b = explanations[j];
      if (a.wishId !== b.wishId) continue;
      const declared = (a.mutexWith ?? []).includes(b.id) || (b.mutexWith ?? []).includes(a.id);
      const sameSlot = a.about && b.about && a.about === b.about && a.value !== b.value;
      if (declared || sameSlot) pairs.push([a.id, b.id]);
    }
  }
  return pairs;
}

export function judge(state) {
  const excludes = excludesOf(state.explanations);
  const built = toTheory({ ...state, excludes });
  const result = evaluate(built.theory);
  const rows = state.explanations.map((ex) => {
    const head = headOf(ex.id);
    return {
      id: ex.id,
      head,
      text: ex.text,
      label: result.labels.get(head) ?? "none",
      negatedIn: result.labels.get("-" + head) === "in",
      evidence: built.supported.get(head) ?? [],
    };
  });
  const supportedRows = rows.filter((r) => r.label === "in" && !r.negatedIn);
  const undecided = rows.filter((r) => r.label === "und" || r.negatedIn);
  let verdict = VERDICT.UNRESOLVED;
  if (supportedRows.length === 1) verdict = VERDICT.HELD;
  else if (supportedRows.length > 1 || undecided.length > 0) verdict = VERDICT.AMBIGUOUS;
  return { verdict, held: supportedRows, undecided, rows, theory: built.theory, engine: result };
}
