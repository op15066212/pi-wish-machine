// 领域层：愿望是待解释的证据；解释是命题；证据决定解释的 IN/OUT；交付取被外部证据支持的解释。
import { evaluate, headOf, toTheory } from "./arg2p-adapter.mjs";

export const VERDICT = {
  HELD: "held",
  AMBIGUOUS: "ambiguous",
  UNRESOLVED: "unresolved",
};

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
