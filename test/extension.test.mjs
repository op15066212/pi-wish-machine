import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);

async function load() {
  const mod = await jiti.import("../.pi/extensions/wish-machine/index.ts");
  const factory = mod.default ?? mod;
  const tools = new Map();
  const commands = new Map();
  const events = new Map();
  const pi = {
    registerTool: (t) => tools.set(t.name, t),
    registerCommand: (n, c) => commands.set(n, c),
    on: (e, h) => events.set(e, h),
    registerMessageRenderer: () => {},
  };
  factory(pi);
  return { tools, commands, events, pi };
}

function ctxFor(cwd) {
  const notes = [];
  return { cwd, ui: { notify: (m) => notes.push(m) }, notes };
}

test("扩展注册了全部工具、命令与两个事件钩子", async () => {
  const { tools, commands, events } = await load();
  assert.deepEqual(
    [...tools.keys()].sort(),
    ["wish_evidence", "wish_explain", "wish_record", "wish_revise", "wish_status"],
  );
  assert.ok(commands.has("wish"));
  assert.ok(events.has("before_agent_start"));
  assert.ok(events.has("agent_before_settle"));
});

test("愿望 -> 解释 -> 外部证据 => held，且账本落盘", async () => {
  const { tools } = await load();
  const cwd = mkdtempSync(join(tmpdir(), "wish-ext-"));
  const ctx = ctxFor(cwd);

  const w = await tools.get("wish_record").execute("1", { raw: "整理桌面" }, null, null, ctx);
  const wishId = w.details.wish.id;
  assert.ok(existsSync(join(cwd, ".pi/wish-machine/state.jsonl")));

  const h = await tools.get("wish_explain").execute(
    "2",
    { wishId, text: "把桌面文件按类型归到文件夹", about: "method", value: "by-type" },
    null,
    null,
    ctx,
  );
  await tools.get("wish_evidence").execute(
    "3",
    { explanationId: h.details.explanation.id, kind: "external", command: "mkdir x", rc: 0, artifact: "x" },
    null,
    null,
    ctx,
  );

  const s = await tools.get("wish_status").execute("4", {}, null, null, ctx);
  const text = s.content[0].text;
  assert.match(text, /判定：held/);
  assert.match(text, /哈希链自检通过/);
});

test("自报证据不构成支持：判定仍是 unresolved", async () => {
  const { tools } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")));
  const w = await tools.get("wish_record").execute("1", { raw: "整理桌面" }, null, null, ctx);
  const h = await tools.get("wish_explain").execute("2", { wishId: w.details.wish.id, text: "按类型" }, null, null, ctx);
  const ev = await tools.get("wish_evidence").execute(
    "3",
    { explanationId: h.details.explanation.id, kind: "self-report", command: "我说做完了", rc: 0 },
    null,
    null,
    ctx,
  );
  assert.equal(ev.details.counts, false);
  const s = await tools.get("wish_status").execute("4", {}, null, null, ctx);
  assert.match(s.content[0].text, /判定：unresolved/);
});

test("撤回必须带理由，空理由被拒且不落账", async () => {
  const { tools } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")));
  const r = await tools.get("wish_revise").execute("1", { targetId: "h_1", reason: "   " }, null, null, ctx);
  assert.equal(r.details.ok, false);
  assert.match(r.content[0].text, /拒绝/);
});

test("首次注入含愿望定义，第二次不再重复", async () => {
  const { tools, events } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")));
  const before = events.get("before_agent_start");
  await tools.get("wish_record").execute("1", { raw: "整理桌面" }, null, null, ctx);

  const first = await before({}, ctx);
  assert.match(first.message.content, /<wish-definition>/);
  assert.match(first.message.content, /愿望 = 一句待解释的话/);

  const second = await before({}, ctx);
  assert.doesNotMatch(second.message.content, /<wish-definition>/);
  assert.match(second.message.content, /<wish-ledger>/);
});

test("held 时账本显示命令与产物路径", async () => {
  const { tools } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")));
  const w = await tools.get("wish_record").execute("1", { raw: "整理桌面" }, null, null, ctx);
  const h = await tools.get("wish_explain").execute("2", { wishId: w.details.wish.id, text: "按类型归档" }, null, null, ctx);
  await tools.get("wish_evidence").execute(
    "3",
    { explanationId: h.details.explanation.id, kind: "external", command: "mkdir out", rc: 0, artifact: "out/a.txt" },
    null,
    null,
    ctx,
  );
  const s = await tools.get("wish_status").execute("4", {}, null, null, ctx);
  assert.match(s.content[0].text, /\$mkdir out/);
  assert.match(s.content[0].text, /rc=0/);
  assert.match(s.content[0].text, /产物 out\/a\.txt/);
});

test("撤回证据后 held 回退成 unresolved（可废止闭环）", async () => {
  const { tools } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")));
  const w = await tools.get("wish_record").execute("1", { raw: "整理桌面" }, null, null, ctx);
  const h = await tools.get("wish_explain").execute("2", { wishId: w.details.wish.id, text: "按类型归档" }, null, null, ctx);
  const ev = await tools.get("wish_evidence").execute(
    "3",
    { explanationId: h.details.explanation.id, kind: "external", command: "mkdir out", rc: 0, artifact: "out/a.txt" },
    null,
    null,
    ctx,
  );
  const before = await tools.get("wish_status").execute("4", {}, null, null, ctx);
  assert.match(before.content[0].text, /判定：held/);

  await tools.get("wish_revise").execute(
    "5",
    { targetId: ev.details.evidence.id, reason: "这条命令其实没跑，是抄来的" },
    null,
    null,
    ctx,
  );
  const after = await tools.get("wish_status").execute("6", {}, null, null, ctx);
  assert.match(after.content[0].text, /判定：unresolved/);
});

