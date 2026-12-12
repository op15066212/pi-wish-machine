import test from "node:test";
import assert from "node:assert/strict";
import { judge, reduce } from "../lib/wish.mjs";
import { headOf } from "../lib/arg2p-adapter.mjs";

test("不同的解释不能共用依据，撤回时只撤受影响的结论", () => {
  const events = ["x-y", "x_y"].map((id) => ({ kind: "explanation", payload: { id, wishId: "w" } }));
  const add = (id, explanationId) => events.push({
    kind: "evidence", payload: { id, explanationId, kind: "external", rc: 0, command: "check", artifact: id },
  });
  const held = () => judge(reduce(events)).held.map(({ id, evidence }) => [id, evidence]);
  add("e-1", "x-y");
  assert.deepEqual(held(), [["x-y", ["e-1"]]]);
  add("e_1", "x_y");
  assert.deepEqual(held(), [["x-y", ["e-1"]], ["x_y", ["e_1"]]]);
  events.push({ kind: "revision", payload: { targetId: "e-1", reason: "原样本已失效" } });
  assert.deepEqual(held(), [["x_y", ["e_1"]]]);
});

test("编号兼容已有短标识，区分中文、符号和相同长前缀", () => {
  assert.equal(headOf("h_123"), "h_h_123");
  const prefix = "a".repeat(50);
  const ids = ["甲", "乙", "_", "-", "x_", "x-y", "x_y", prefix + "a", prefix + "b"];
  assert.equal(new Set(ids.map(headOf)).size, ids.length);
});
