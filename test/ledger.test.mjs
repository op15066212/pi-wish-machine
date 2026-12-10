import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { append, read, verify } from "../lib/ledger.mjs";

const tmpFile = () => join(mkdtempSync(join(tmpdir(), "wish-")), "state.jsonl");

test("追加三条后哈希链自检通过", () => {
  const f = tmpFile();
  append(f, "wish", { raw: "整理桌面" });
  append(f, "explanation", { text: "按类型分组" });
  append(f, "evidence", { rc: 0 });
  assert.equal(read(f).length, 3);
  assert.deepEqual(verify(f).ok, true);
});

test("手改任意一行都会被检出，并指出行号", () => {
  const f = tmpFile();
  append(f, "wish", { raw: "a" });
  append(f, "wish", { raw: "b" });
  const lines = readFileSync(f, "utf8").split("\n");
  const obj = JSON.parse(lines[0]);
  obj.payload.raw = "被改过";
  lines[0] = JSON.stringify(obj);
  writeFileSync(f, lines.join("\n"), "utf8");
  const v = verify(f);
  assert.equal(v.ok, false);
  assert.equal(v.at, 1);
});

test("删除中间一条会让后一条的 prev 对不上", () => {
  const f = tmpFile();
  append(f, "wish", { raw: "a" });
  append(f, "wish", { raw: "b" });
  append(f, "wish", { raw: "c" });
  const lines = readFileSync(f, "utf8").split("\n").filter(Boolean);
  writeFileSync(f, [lines[0], lines[2]].join("\n") + "\n", "utf8");
  assert.equal(verify(f).ok, false);
});
