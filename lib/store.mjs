// 状态放会话 entry（照 pi-goal 的 persistence：pi.appendEntry + 从 branch 读）。
// 好处：天然按会话隔离——一个会话一个账本，换会话不会看到别人的愿望；也不需要自己算哈希目录。
// 账本仍是 append-only 的事件序列，每条新事件写一次整个数组（pi-goal 也是每次写全量快照）。
import { createHash } from "node:crypto";
import { GENESIS, canonical, hashOf, seal } from "./ledger.mjs";

export const STATE_TYPE = "wish-state";

// 会话标识：一个会话一个专门的哈希。entry 本来就属于会话，这里再显式记一份，
// 好处是审计时能直接说出「这份账本属于哪个会话」，不必靠 entry 在不在 branch 里推断。
export function sessionHash(ctx) {
  const id = ctx?.sessionManager?.getSessionId?.();
  const src = typeof id === "string" && id.length ? id : String(ctx?.cwd ?? "unknown");
  return createHash("sha256").update(src, "utf8").digest("hex").slice(0, 16);
}

export function loadEvents(pi, ctx) {
  const branch = ctx?.sessionManager?.getBranch?.() ?? ctx?.sessionManager?.getEntries?.() ?? [];
  for (let i = branch.length - 1; i >= 0; i -= 1) {
    const entry = branch[i];
    if (entry?.type === "custom" && entry.customType === STATE_TYPE) {
      const events = entry.data?.events;
      return Array.isArray(events) ? events : [];
    }
  }
  return [];
}

export function appendEvent(pi, ctx, kind, payload) {
  const events = loadEvents(pi, ctx);
  const prev = events.length ? events.at(-1).hash : GENESIS;
  const sealed = seal(
    { seq: events.length + 1, kind, at: new Date().toISOString(), payload },
    prev,
  );
  pi.appendEntry(STATE_TYPE, { session: sessionHash(ctx), events: [...events, sealed] });
  return sealed;
}

export function verifyEvents(events) {
  let prev = GENESIS;
  for (const [i, e] of events.entries()) {
    if (e.prev !== prev) return { ok: false, at: i + 1, reason: "prev 与上一条不符" };
    if (hashOf(canonical(e)) !== e.hash) return { ok: false, at: i + 1, reason: "hash 与内容不符" };
    prev = e.hash;
  }
  return { ok: true, count: events.length };
}
