import { test } from "node:test";
import assert from "node:assert/strict";
import { judge, excludesOf, VERDICT } from "../lib/wish.mjs";

const ex = (id, extra = {}) => ({
  id,
  wishId: "w1",
  text: "解释 " + id,
  about: "target-dir",
  value: "desktop",
  ...extra,
});
const ev = (id, explanationId, kind, rc) => ({ id, explanationId, kind, rc, command: "cmd", artifact: "/tmp/x" });

test("单方外部证据 => held", () => {
  const r = judge({ explanations: [ex("h1")], evidence: [ev("e1", "h1", "external", 0)] });
  assert.equal(r.verdict, VERDICT.HELD);
  assert.equal(r.held.length, 1);
  assert.ok(r.engine.arguments >= 1);
});

test("两条互斥解释都有外部证据 => ambiguous（同级冲突不裁决）", () => {
  const r = judge({
    explanations: [ex("h1"), ex("h2", { value: "cwd" })],
    evidence: [ev("e1", "h1", "external", 0), ev("e2", "h2", "external", 0)],
  });
  assert.equal(r.verdict, VERDICT.AMBIGUOUS);
  assert.equal(r.held.length, 0);
  assert.ok(r.engine.attacks >= 2);
});

test("只有自报证据 => unresolved（自报不算支持）", () => {
  const r = judge({ explanations: [ex("h1")], evidence: [ev("e1", "h1", "self-report", 0)] });
  assert.equal(r.verdict, VERDICT.UNRESOLVED);
  assert.equal(r.engine.arguments, 0);
});

test("外部证据 rc=1 => unresolved（失败证据不支持）", () => {
  const r = judge({ explanations: [ex("h1")], evidence: [ev("e1", "h1", "external", 1)] });
  assert.equal(r.verdict, VERDICT.UNRESOLVED);
});

test("无解释 => unresolved", () => {
  assert.equal(judge({ explanations: [], evidence: [] }).verdict, VERDICT.UNRESOLVED);
});

test("同槽不同值判互斥，同值不判互斥", () => {
  assert.equal(excludesOf([ex("h1"), ex("h2", { value: "cwd" })]).length, 1);
  assert.equal(excludesOf([ex("h1"), ex("h2")]).length, 0);
});

test("不同愿望下的解释不互斥", () => {
  assert.equal(excludesOf([ex("h1"), ex("h2", { wishId: "w2", value: "cwd" })]).length, 0);
});
