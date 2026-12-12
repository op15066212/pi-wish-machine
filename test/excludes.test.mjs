import test from "node:test";
import assert from "node:assert/strict";
import { excludesOf } from "../lib/wish.mjs";

test("交错愿望：只比较同一愿望，按原输入顺序列出冲突", () => {
  const rows = [
    { wishId: "x", id: "a", about: "mode", value: 1, mutexWith: ["b"] },
    { wishId: "y", id: "b", about: "mode", value: 2, mutexWith: ["d"] },
    { wishId: "x", id: "c", about: "mode", value: 2 },
    { wishId: "y", id: "d" },
    { wishId: "x", id: "e", about: "mode", value: 2, mutexWith: ["c"] },
  ];
  assert.deepEqual(excludesOf(rows), [["a", "c"], ["a", "e"], ["b", "d"], ["c", "e"]]);
  assert.deepEqual(excludesOf(rows.slice(0, 2)), []);
  assert.deepEqual(excludesOf([]), []);
});
