// 事件账本：只追加，带哈希链。改动任何一条，verify() 就在那条报错。
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export const GENESIS = "0".repeat(64);
export const hashOf = (s) => createHash("sha256").update(s, "utf8").digest("hex");

export function canonical(e) {
  return JSON.stringify([e.seq, e.kind, e.at, e.payload, e.prev]);
}

export function seal(event, prevHash) {
  const body = { ...event, prev: prevHash ?? GENESIS };
  return { ...body, hash: hashOf(canonical(body)) };
}

export function read(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((line, i) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error("ledger 第 " + (i + 1) + " 行不是合法 JSON");
      }
    });
}

export function append(file, kind, payload, at = new Date().toISOString()) {
  mkdirSync(dirname(file), { recursive: true });
  const events = read(file);
  const prev = events.length ? events.at(-1).hash : GENESIS;
  const e = seal({ seq: events.length + 1, kind, at, payload }, prev);
  appendFileSync(file, JSON.stringify(e) + "\n", "utf8");
  return e;
}

export function verify(file) {
  let prev = GENESIS;
  const events = read(file);
  for (const [i, e] of events.entries()) {
    if (e.prev !== prev) return { ok: false, at: i + 1, reason: "prev 与上一条不符" };
    if (hashOf(canonical(e)) !== e.hash) return { ok: false, at: i + 1, reason: "hash 与内容不符" };
    prev = e.hash;
  }
  return { ok: true, count: events.length };
}
