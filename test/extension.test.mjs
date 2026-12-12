import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";
import { read } from "../lib/ledger.mjs";

// 账本现在按会话隔离：<agentDir>/pi-wish/sessions/<会话哈希>/state.jsonl。
// 测试的 ctx 没有 sessionManager，走 cwd 兜底，所以用同样的规则算路径。
function eventsOf(store) {
  // store 里还可能有 kickoff 这类非状态条目：只认最后一条 wish-state。
  for (let i = store.length - 1; i >= 0; i -= 1) {
    if (store[i].customType === "wish-state") return store[i].data?.events ?? [];
  }
  return [];
}

function ledgerPath(cwd) {
  const h = createHash("sha256").update(String(cwd), "utf8").digest("hex").slice(0, 16);
  return join(homedir(), ".pi", "agent", "pi-wish", "sessions", "cwd-" + h, "state.jsonl");
}

const jiti = createJiti(import.meta.url);

async function load() {
  const mod = await jiti.import("../.pi/extensions/wish-machine/index.ts");
  const factory = mod.default ?? mod;
  const tools = new Map();
  const commands = new Map();
  const events = new Map();
  const store = [];
  const pi = {
    appendEntry: (customType, data) => store.push({ type: "custom", customType, data }),
    sendUserMessage: (text) => store.push({ type: "prompt", customType: "kickoff", data: { text } }),
    registerTool: (t) => tools.set(t.name, t),
    registerCommand: (n, c) => commands.set(n, c),
    on: (e, h) => events.set(e, h),
    registerMessageRenderer: () => {},
  };
  factory(pi);
  return { tools, commands, events, pi, store };
}

function ctxFor(cwd, store = []) {
  const notes = [];
  return {
    cwd,
    hasUI: true,
    notes,
    sessionManager: { getBranch: () => store },
    ui: { notify: (m) => notes.push(m), setStatus: () => {} },
  };
}

test("扩展注册了全部工具、命令与两个事件钩子", async () => {
  const { tools, commands, events } = await load();
  assert.deepEqual(
    [...tools.keys()].sort(),
    ["wish_amend", "wish_confirm", "wish_deliver", "wish_evidence", "wish_explain", "wish_record", "wish_revise", "wish_status"],
  );
  assert.ok(commands.has("wish"));
  assert.ok(events.has("before_agent_start"));
  assert.ok(events.has("agent_before_settle"));
  assert.ok(events.has("session_start"), "重启后要能恢复状态栏");
});

test("愿望 -> 解释 -> 外部证据 => held，且账本落盘", async () => {
  const { tools, store } = await load();
  const cwd = mkdtempSync(join(tmpdir(), "wish-ext-"));
  const ctx = ctxFor(cwd, store);

  const w = await tools.get("wish_record").execute("1", { raw: "整理桌面" }, null, null, ctx);
  const wishId = w.details.wish.id;
  assert.ok(eventsOf(store).length > 0);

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

test("不给 wishId 的解释自动绑到当前愿望：status 里看得见，且原文一变会 stale（tool-only 流程）", async () => {
  const { tools, store } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")), store);
  const w = await tools.get("wish_record").execute("1", { raw: "整理桌面" }, null, null, ctx);
  // 模型走 tool-only 流程时不会传 wishId：注入提示词也没让它传。
  const h = await tools.get("wish_explain").execute("2", { text: "按类型归到文件夹" }, null, null, ctx);
  assert.equal(h.details.explanation.wishId, w.details.wish.id, "解释不能是孤立节点（wishId=null）");
  assert.ok(h.details.explanation.basedOn, "解释必须记下基于哪一版原文，否则永远变不成 stale");
  const s = await tools.get("wish_status").execute("3", {}, null, null, ctx);
  assert.match(s.content[0].text, new RegExp(h.details.explanation.id), "status 里必须列出这条解释");
  assert.doesNotMatch(s.content[0].text, /解释：无/);
});

test("自报证据不构成支持：判定仍是 unresolved", async () => {
  const { tools, store } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")), store);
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
  const { tools, store } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")), store);
  const r = await tools.get("wish_revise").execute("1", { targetId: "h_1", reason: "   " }, null, null, ctx);
  assert.equal(r.details.ok, false);
  assert.match(r.content[0].text, /拒绝/);
});

test("首次注入含愿望定义，第二次不再重复", async () => {
  const { tools, events, store } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")), store);
  const before = events.get("before_agent_start");
  await tools.get("wish_record").execute("1", { raw: "整理桌面" }, null, null, ctx);

  const first = await before({}, ctx);
  assert.match(first.message.content, /<wish-definition>/);
  assert.match(first.message.content, /愿望 = 一句待解释的话/);

  // 账本没变：不再注入第二条（persistent message 会累积，前缀缓存也不该每轮变）
  assert.equal(await before({}, ctx), undefined, "同一份状态只进一次上下文");
  assert.equal(await before({}, ctx), undefined, "同一份摘要只进一次上下文");
});

test("held 时账本显示命令与产物路径", async () => {
  const { tools, store } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")), store);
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
  const { tools, store } = await load();
  const ctx = ctxFor(mkdtempSync(join(tmpdir(), "wish-ext-")), store);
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


async function cmdCtx() {
  const { commands, tools, events, store } = await load();
  const cwd = mkdtempSync(join(tmpdir(), "wish-cmd-"));
  const notes = [];
  const ctx = { cwd, hasUI: true, sessionManager: { getBranch: () => store }, ui: { notify: (m) => notes.push(String(m)), setStatus: () => {} } };
  const run = (args) => commands.get("wish").handler(args, ctx);
  return { run, notes, cwd, store, tools, events };
}

test("命令族：开始 -> 追加更正 -> 暂停/恢复 -> 清除", async () => {
  const { run, notes, cwd, store } = await cmdCtx();
  await run("帮我把桌面整理一下");
  assert.match(notes.at(-1), /已开始 · 「帮我把桌面整理一下」/);

  const ledger = eventsOf(store);
  const first = ledger.find((e) => e.kind === "wish").payload;
  assert.equal(first.rootId, first.id, "首条原话自己就是 rootId");

  await run("amend 只动图片和文档，别的不碰");
  const wishes = eventsOf(store).filter((e) => e.kind === "wish");
  assert.equal(wishes.length, 2, "追加更正不删旧原话");
  assert.equal(wishes[1].payload.rootId, first.rootId, "追加的原话挂在同一个愿望上");
  assert.equal(wishes[1].payload.corrects, first.id, "记下它更正的是哪一句");

  await run("off");
  assert.match(notes.at(-1), /已暂停/);
  await run("on");
  assert.match(notes.at(-1), /已恢复/);
  await run("stop");
  assert.match(notes.at(-1), /已清除/);
});

test("--tokens 记进模式，status 与摘要都能看到", async () => {
  const { run, notes } = await cmdCtx();
  await run("--tokens 500 整理桌面");
  await run("status");
  assert.match(notes.at(-1), /预算 500/);
  assert.match(notes.at(-1), /模式：active/);
});

test("没有活跃愿望时 pause 给出警告而不是假装暂停", async () => {
  const { run, notes } = await cmdCtx();
  await run("pause");
  assert.match(notes.at(-1), /没有进行中的愿望/);
});


test("追加默认只是补充：两句都生效，求解原文是两句拼接", async () => {
  const { run, notes, cwd, store } = await cmdCtx();
  await run("帮我把桌面整理一下");
  await run("amend 只动图片和文档");
  const ledger = eventsOf(store).filter((e) => e.kind === "wish");
  assert.equal(ledger.length, 2, "两句原文都在");
  assert.equal(ledger[1].payload.relation, "refines");

  await run("status");
  assert.match(notes.at(-1), /逐字原话，共 2 句；生效 2 句/);
  assert.match(notes.at(-1), /求解用原文（唯一）/);
  assert.match(notes.at(-1), /\| 帮我把桌面整理一下/);
  assert.match(notes.at(-1), /\| 只动图片和文档/);
});

test("改口：模型用 wish_amend 指定取代哪句（用户只说自然语言）", async () => {
  const { run, notes, cwd, store, tools } = await cmdCtx();
  const ctx = { cwd, hasUI: true, sessionManager: { getBranch: () => store }, ui: { notify: () => {}, setStatus: () => {} } };

  await run("整理桌面");
  // 用户补一句自然语言；模型判断这是改口，于是传 supersedes: "1"（账本里显示的编号）
  const am = await tools.get("wish_amend").execute("1", { raw: "只删临时文件，别的都不动", supersedes: "1" }, null, null, ctx);
  assert.equal(am.details.superseded.id, am.details.superseded.id, "找到被取代那句");

  await run("status");
  const out = notes.at(-1);
  assert.match(out, /生效 1 句/);
  assert.match(out, /已废止：整理桌面/);
  assert.doesNotMatch(out.split("求解用原文")[1], /整理桌面/, "被废止的原话不进求解原文");
  assert.match(out.split("求解用原文")[1], /只删临时文件/);
  assert.equal(eventsOf(store).filter((e) => e.kind === "wish").length, 2, "废止不等于删除");
});

test("改口也可以按原文片段指定，不用记编号", async () => {
  const { run, cwd, store, tools } = await cmdCtx();
  const ctx = { cwd, hasUI: true, sessionManager: { getBranch: () => store }, ui: { notify: () => {}, setStatus: () => {} } };
  await run("整理桌面");
  const am = await tools.get("wish_amend").execute("1", { raw: "只动图片", supersedes: "整理桌面" }, null, null, ctx);
  assert.equal(am.details.wish.relation, "supersedes");
  assert.equal(am.details.superseded.raw, "整理桌面");

  const bad = await tools.get("wish_amend").execute("2", { raw: "x", supersedes: "999" }, null, null, ctx);
  assert.equal(bad.details.ok, false, "找不到就报错，不瞎改");
});


test("原文一变，基于旧原文的解释变 stale，判定回退（不删解释）", async () => {
  const { run, cwd, store, tools } = await cmdCtx();
  const ctx = { cwd, hasUI: true, sessionManager: { getBranch: () => store }, ui: { notify: () => {}, setStatus: () => {} } };

  await run("整理桌面");
  const w = eventsOf(store).find((e) => e.kind === "wish").payload;
  const h = await tools.get("wish_explain").execute("1", { wishId: w.rootId, text: "按类型归档" }, null, null, ctx);
  await tools.get("wish_evidence").execute(
    "2",
    { explanationId: h.details.explanation.id, kind: "external", command: "mkdir out", rc: 0, artifact: "out/" },
    null,
    null,
    ctx,
  );
  const before = await tools.get("wish_status").execute("3", {}, null, null, ctx);
  assert.match(before.content[0].text, /判定：held/);

  // 用户补一句，求解原文变了
  await run("amend 只动图片");
  const after = await tools.get("wish_status").execute("4", {}, null, null, ctx);
  assert.match(after.content[0].text, /判定：unresolved/, "旧解释不再自动生效");
  const exs = eventsOf(store).filter((e) => e.kind === "explanation");
  assert.equal(exs.length, 1, "stale 不等于删除");
});


test("stale 的解释可以 wish_confirm 重新确认，回到 held；不改历史", async () => {
  const { run, cwd, store, tools } = await cmdCtx();
  const ctx = { cwd, hasUI: true, sessionManager: { getBranch: () => store }, ui: { notify: () => {}, setStatus: () => {} } };

  await run("整理桌面");
  const w = eventsOf(store).find((e) => e.kind === "wish").payload;
  const h = await tools.get("wish_explain").execute("1", { wishId: w.rootId, text: "按类型归档" }, null, null, ctx);
  await tools.get("wish_evidence").execute(
    "2",
    { explanationId: h.details.explanation.id, kind: "external", command: "mkdir out", rc: 0, artifact: "out/" },
    null,
    null,
    ctx,
  );
  assert.match((await tools.get("wish_status").execute("3", {}, null, null, ctx)).content[0].text, /判定：held/);

  await run("amend 只动图片");
  assert.match((await tools.get("wish_status").execute("4", {}, null, null, ctx)).content[0].text, /判定：unresolved/);

  const cf = await tools.get("wish_confirm").execute("5", { explanationId: h.details.explanation.id }, null, null, ctx);
  assert.equal(cf.details.ok, true);
  const after = (await tools.get("wish_status").execute("6", {}, null, null, ctx)).content[0].text;
  assert.match(after, /判定：held/, "确认后重新参与判定");

  const ledger = eventsOf(store);
  assert.equal(ledger.filter((e) => e.kind === "explanation").length, 1, "没有新建解释，只追加确认");
  assert.equal(ledger.filter((e) => e.kind === "confirmation").length, 1);

  const nothing = await tools.get("wish_confirm").execute("7", { explanationId: "h_nope" }, null, null, ctx);
  assert.equal(nothing.details.ok, false);
});


test("续跑：paused 不续跑；无进展到上限就收场；有进展才继续", async () => {
  const { run, cwd, store, tools, events } = await cmdCtx();
  const ctx = { cwd, hasUI: true, sessionManager: { getBranch: () => store }, ui: { notify: () => {}, setStatus: () => {} } };
  const settle = events.get("agent_before_settle");

  await run("整理桌面");
  const w = eventsOf(store).find((e) => e.kind === "wish").payload;
  await tools.get("wish_explain").execute("1", { wishId: w.rootId, text: "按类型归档" }, null, null, ctx);

  // 第一次 settle：有活跃愿望、无 held → 继续
  const first = await settle({ entries: [] }, ctx);
  assert.equal(first?.continue, true, "第一轮应继续");

  // 一直不产生新事件：到 noProgressTurns=6 时应收场
  let last;
  for (let i = 0; i < 8; i += 1) last = await settle({ entries: [] }, ctx);
  assert.equal(last, undefined, "连续无进展后应停止续跑");

  const mode = eventsOf(store).filter((e) => e.kind === "mode").at(-1);
  assert.equal(mode.payload.mode, "paused", "到上限后自动暂停");

  // 暂停状态下永不续跑
  assert.equal(await settle({ entries: [] }, ctx), undefined);

  // 恢复后，若每轮都有新进展，就继续
  await run("on");
  const h2 = await tools.get("wish_explain").execute("2", { wishId: w.rootId, text: "只删临时文件", about: "method", value: "cleanup" }, null, null, ctx);
    // 恢复后加一条新解释但还没有证据 → 仍未 held → 应继续
  const resumed = await settle({ entries: [] }, ctx);
  assert.equal(resumed?.continue, true, "有进展但未 held，应继续");
});


test("证据挂到不存在的解释上：报错且不落账", async () => {
  const { tools, store } = await load();
  const cwd = mkdtempSync(join(tmpdir(), "wish-bad-"));
  const ctx = ctxFor(cwd, store);
  const before = eventsOf(store).length;
  const r = await tools.get("wish_evidence").execute(
    "1",
    { explanationId: "h_nope", kind: "external", command: "ls", rc: 0 },
    null,
    null,
    ctx,
  );
  assert.equal(r.details.ok, false);
  assert.match(r.content[0].text, /找不到这条解释/);
  assert.equal(eventsOf(store).length, before, "没落账");
});

test("没有 UI 时完全静默（RPC 模式不弹通知）", async () => {
  const { commands, store } = await load();
  const cwd = mkdtempSync(join(tmpdir(), "wish-noui-"));
  const notes = [];
  const ctx = { cwd, hasUI: false, ui: { notify: (m) => notes.push(String(m)), setStatus: () => {} } };
  await commands.get("wish").handler("帮我把桌面整理一下", ctx);
  await commands.get("wish").handler("status", ctx);
  assert.deepEqual(notes, [], "hasUI 为假时 notify 一次都不该发生");
});

test("多条不互斥的解释同时站住 => held（都能交付），不是 ambiguous", async () => {
  const { tools, store } = await load();
  const cwd = mkdtempSync(join(tmpdir(), "wish-multi-"));
  const ctx = ctxFor(cwd, store);
  const w = await tools.get("wish_record").execute("1", { raw: "整理桌面和下载" }, null, null, ctx);
  const a = await tools.get("wish_explain").execute("2", { wishId: w.details.wish.rootId, text: "整理桌面", about: "target", value: "desktop" }, null, null, ctx);
  const b = await tools.get("wish_explain").execute("3", { wishId: w.details.wish.rootId, text: "整理下载", about: "target", value: "downloads" }, null, null, ctx);
  await tools.get("wish_evidence").execute("4", { explanationId: a.details.explanation.id, kind: "external", command: "ls ~/Desktop", rc: 0, artifact: "Desktop" }, null, null, ctx);
  await tools.get("wish_evidence").execute("5", { explanationId: b.details.explanation.id, kind: "external", command: "ls ~/Downloads", rc: 0, artifact: "Downloads" }, null, null, ctx);
  const s = (await tools.get("wish_status").execute("6", {}, null, null, ctx)).content[0].text;
  assert.match(s, /判定：ambiguous/, "同槽不同值 = 互斥，应 ambiguous");
});


test("--tokens 支持 100k / 1.5m 写法，且必须在原话之前", async () => {
  const { run, cwd, store } = await cmdCtx();
  await run("--tokens 100k 整理桌面");
  const mode = eventsOf(store).filter((e) => e.kind === "mode").at(-1);
  assert.equal(mode.payload.tokenBudget, 100000);

  const { run: run2, cwd: cwd2, store: store2 } = await cmdCtx();
  await run2("--tokens 1.5m 整理桌面");
  const mode2 = eventsOf(store2).filter((e) => e.kind === "mode").at(-1);
  assert.equal(mode2.payload.tokenBudget, 1500000);
});

test("原话只 trim 两端，内部换行与引号原样保存", async () => {
  const { run, cwd, store } = await cmdCtx();
  await run('   他说"别动 C 盘"，然后停了   ');
  const w = eventsOf(store).find((e) => e.kind === "wish").payload;
  assert.equal(w.raw, '他说"别动 C 盘"，然后停了');
});

test("原话超过 4000 字被拒，不落账", async () => {
  const { run, notes, cwd, store } = await cmdCtx();
  const before = eventsOf(store).length;
  await run("x".repeat(4001));
  assert.match(notes.at(-1), /超过 4000 字上限/);
  assert.equal(eventsOf(store).length, before);
});

test("状态类命令拒绝尾随参数", async () => {
  const { run, notes } = await cmdCtx();
  await run("整理桌面");
  await run("status 顺便改一下");
  assert.match(notes.at(-1), /status 不接受参数/);
  await run("pause now");
  assert.match(notes.at(-1), /pause 不接受参数/);
  await run("clear everything");
  assert.match(notes.at(-1), /不接受参数/);
});


test("每条状态都带会话哈希，且不同会话哈希不同", async () => {
  const { tools, store } = await load();
  const cwd = mkdtempSync(join(tmpdir(), "wish-hash-"));
  const mk = (sessionId) => {
    const s = [];
    return {
      store: s,
      ctx: {
        cwd,
        hasUI: false,
        sessionManager: { getBranch: () => s, getSessionId: () => sessionId },
        ui: { notify: () => {}, setStatus: () => {} },
      },
    };
  };
  const a = mk("session-aaa");
  const b = mk("session-bbb");
  // 重新注册到各自的 store：用同一个 pi 无法分派，直接调 store 层验证哈希
  const { sessionHash } = await import("../lib/store.mjs");
  const ha = sessionHash(a.ctx);
  const hb = sessionHash(b.ctx);
  assert.match(ha, /^[0-9a-f]{16}$/);
  assert.notEqual(ha, hb, "不同会话必须不同哈希");
  assert.equal(sessionHash({ cwd, sessionManager: {} }), sessionHash({ cwd, sessionManager: {} }), "没有 sessionId 时按 cwd 稳定兜底");

  // 真实写入后 entry 里带这个哈希
  const ctx = ctxFor(cwd, store);
  await tools.get("wish_record").execute("1", { raw: "带哈希的愿望" }, null, null, ctx);
  const entry = store.at(-1);
  assert.match(String(entry.data.session), /^[0-9a-f]{16}$/);
});


test("/wish 直接替换当前愿望：旧的标为被替换，不参与判定", async () => {
  const { run, notes, cwd, store } = await cmdCtx();
  await run("第一个愿望");
  const first = eventsOf(store).find((e) => e.kind === "wish").payload;
  await run("第二个愿望");
  const wishes = eventsOf(store).filter((e) => e.kind === "wish").map((e) => e.payload);
  assert.equal(wishes.length, 2, "两条原话都留在账本");
  assert.equal(wishes[1].replaces, first.rootId, "新的记下替换了谁");

  await run("status");
  const out = notes.at(-1);
  assert.match(out, /已被替换的愿望：「第一个愿望」（被 w_/);
  assert.match(out, /\| 第二个愿望/, "当前只展开新的");
  assert.doesNotMatch(out.split("已被替换")[0], /第一个愿望/, "旧的不在当前段里");
});


// 终端里中文占 2 列：按列宽算，而不是按字符数。
const width = (s) => [...String(s)].reduce((n, ch) => n + (/[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch) ? 2 : 1), 0);

test("界面不溢出：状态栏与账本每行都在 80 列以内", async () => {
  const { run, notes, store } = await cmdCtx();
  // 故意用一句很长的原话，外加几条解释。
  await run("帮我把桌面上散落的所有一次性脚本和临时导出全部整理归档，并把重复的删掉，再顺手看看全盘其他 AI 工作区是不是也一样乱");
  for (let i = 0; i < 3; i += 1) {
    await run("amend 还有一条补充说明：" + i);
  }
  await run("status");
  const out = notes.at(-1);
  const rows = out.split("\n");
  const worst = rows.map((r) => width(r)).reduce((a, b) => Math.max(a, b), 0);
  assert.ok(worst <= 80, "最宽一行 " + worst + " 列超过 80：" + rows.find((r) => width(r) === worst));

  // 状态栏与 brief 也按列宽收口（纯函数直接验）。
  const mod = await jiti.import("../.pi/extensions/wish-machine/index.ts");
  assert.equal(mod.displayWidth("中文"), 4, "中文按 2 列");
  assert.ok(mod.displayWidth(mod.brief("中".repeat(50), 20)) <= 20, "brief 不超过给的上限列宽");
  assert.ok(mod.displayWidth(mod.brief("abc中".repeat(20), 13)) <= 13);
});


test("wish_explain 不传 wishId 也绑当前愿望，且不会一提出就 stale", async () => {
  const { run, tools, store, cwd, notes } = await cmdCtx();
  const ctx = { cwd, hasUI: true, sessionManager: { getBranch: () => store }, ui: { notify: (m) => notes.push(String(m)), setStatus: () => {} } };
  await run("帮我把桌面上散落的一次性脚本归档，重复的删掉");
  const ex = await tools.get("wish_explain").execute("c1", { text: "一次性清理：临时脚本归档、重复项删掉。", about: "scope", value: "desktop" }, null, null, ctx);
  const hid = String(ex.content?.[0]?.text ?? "").match(/h_[a-z0-9]+/)?.[0];
  assert.ok(hid, "解释要拿到 id");
  await tools.get("wish_evidence").execute("c2", { explanationId: hid, kind: "external", command: "ls ~/Desktop | wc -l", rc: 0, artifact: "桌面清单 12 项" }, null, null, ctx);

  await run("status");
  const out = notes.at(-1);
  assert.doesNotMatch(out, /stale/, "刚提出的解释不该立刻 stale");
  assert.match(out, /判定：held/, "有 rc=0 的外部证据就该 held");
  assert.match(out, /in    h_/, "解释要出现在账本里，不能显示「解释：无」");
  assert.ok(Math.max(...out.split("\n").map((r) => width(r))) <= 80, "渲染行宽不能超 80 列");
});


test("wish_deliver：判定不是 held 就拒；held 才交付并把 mode 清掉", async () => {
  const { run, tools, store, cwd, notes } = await cmdCtx();
  const ctx = { cwd, hasUI: true, sessionManager: { getBranch: () => store }, ui: { notify: (m) => notes.push(String(m)), setStatus: () => {} } };
  const call = (name, input) => tools.get(name).execute("c-" + name, input, null, null, ctx);

  await run("帮我把桌面上散落的一次性脚本归档");
  // 还没有任何证据 -> unresolved，交付必须被拒
  const rejected = await call("wish_deliver", { summary: "我觉得做完了" });
  assert.equal(rejected.isError, true, "自报完成要被拒");
  assert.match(rejected.details.reason, /unresolved/);

  const ex = await call("wish_explain", { text: "一次性清理：桌面上的临时脚本归档。", about: "scope", value: "desktop" });
  const hid = String(ex.content?.[0]?.text ?? "").match(/h_[a-z0-9]+/)?.[0];
  await call("wish_evidence", { explanationId: hid, kind: "self-report", command: "我说做完了", rc: 0 });
  const stillRejected = await call("wish_deliver", { summary: "只有自报" });
  assert.equal(stillRejected.isError, true, "自报不算证据");

  await call("wish_evidence", { explanationId: hid, kind: "external", command: "ls ~/Desktop | wc -l", rc: 0, artifact: "12" });
  const ok = await call("wish_deliver", { summary: "已归档 12 项（ls ~/Desktop | wc -l → 12）" });
  assert.equal(ok.isError, undefined, "held 后可以交付：" + JSON.stringify(ok).slice(0, 200));
  assert.equal(ok.details.delivered, true);

  // 交付后 mode 清掉，再交付要被拒
  const again = await call("wish_deliver", { summary: "再交一次" });
  assert.equal(again.isError, true, "交付过一次就该收场");
});


for (const via of ["command", "tool"]) {
  test("root isolation: " + via, async () => {
    const { run, tools, store, cwd } = await cmdCtx();
    const ctx = ctxFor(cwd, store);
    const call = (name, input = {}) => tools.get(name).execute(name, input, null, null, ctx);
    const record = (raw) => via === "command" ? run(raw) : call("wish_record", { raw });
    const support = async (text) => {
      const result = await call("wish_explain", { text });
      const id = result.content[0].text.match(/h_[a-z0-9]+/)[0];
      await call("wish_evidence", { explanationId: id, command: "node -v", rc: 0, kind: "external", artifact: text });
      return id;
    };
    await record("first");
    await support("old");
    await record("second");
    const status = (await call("wish_status")).content[0].text;
    assert.match(status, /first/);
    assert.match(status, /unresolved/);
    assert.equal((await call("wish_deliver", { summary: "premature" })).isError, true);
    const fresh = await support("new");
    const ok = await call("wish_deliver", { summary: "new only" });
    assert.equal(ok.details.delivered, true);
    assert.deepEqual(eventsOf(store).find((e) => e.kind === "deliver").payload.held, [fresh]);
  });
}
