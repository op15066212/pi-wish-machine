// @ts-nocheck —— 核心是 lib/*.mjs（JSDoc 类型），运行时才是真值；这里不复制第二份类型。
import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { join } from "node:path";
import { append, read, verify } from "../../../lib/ledger.mjs";
import { judge, reduce } from "../../../lib/wish.mjs";
import { DEFINITION, TOOL_GUIDE, stateBlock } from "../../../lib/prompt.mjs";
import { randomUUID } from "node:crypto";

const DIR = ".pi/wish-machine";
const stateFile = (cwd) => join(cwd, DIR, "state.jsonl");
const newId = (p) => p + "_" + randomUUID().slice(0, 8);

function snapshot(cwd) {
  const events = read(stateFile(cwd));
  const chain = verify(stateFile(cwd));
  const state = reduce(events);
  const verdict = judge(state);
  return { events, chain, state, verdict };
}

function render(cwd) {
  const { state, verdict, chain } = snapshot(cwd);
  if (!state.wishes.length) return "还没有愿望。用 /wish <原话> 登记一条。";
  const lines = [];
  for (const w of state.wishes) {
    lines.push("愿望（原话，不可判）：" + w.raw);
    const exs = state.explanations.filter((x) => x.wishId === w.id);
    if (!exs.length) {
      lines.push("  解释：无 —— 未消解，先提出候选解释，不要直接动手。");
      continue;
    }
    for (const ex of exs) {
      const row = verdict.rows.find((r) => r.id === ex.id);
      lines.push("  " + (row?.label ?? "none").padEnd(4) + " " + ex.id + "  " + ex.text);
      for (const evId of row?.evidence ?? []) {
        const ev = state.evidence.find((x) => x.id === evId);
        if (!ev) continue;
        lines.push(
          "        证据 " + ev.id + "  $" + ev.command + "  rc=" + ev.rc + (ev.artifact ? "  产物 " + ev.artifact : "  产物（未记）"),
        );
      }
      const selfReported = state.evidence.filter(
        (x) => x.explanationId === ex.id && !(x.kind === "external" && x.rc === 0),
      );
      for (const ev of selfReported) {
        lines.push("        不算支持 " + ev.id + "  " + (ev.kind === "self-report" ? "自报" : "rc=" + ev.rc));
      }
    }
  }
  lines.push("判定：" + verdict.verdict + "（held " + verdict.held.length + " / undecided " + verdict.undecided.length + "）");
  lines.push("账本：" + chain.count + " 条" + (chain.ok ? "，哈希链自检通过" : "，哈希链断开在第 " + chain.at + " 条"));
  return lines.join("\n");
}

export default function wishMachine(pi: ExtensionAPI) {
  pi.registerCommand("wish", {
    description: "登记一句愿望原话（不解释、不执行）。不带参数则显示当前状态。",
    handler: async (args, ctx) => {
      const raw = String(args ?? "").trim();
      if (!raw) {
        ctx.ui.notify(render(ctx.cwd), "info");
        return;
      }
      const wish = { id: newId("w"), raw, at: new Date().toISOString() };
      append(stateFile(ctx.cwd), "wish", wish);
      ctx.ui.notify("已登记愿望 " + wish.id + "：「" + raw + "」\n下一步：提出候选解释（wish_explain），再给每条解释记外部证据。", "info");
    },
  });

  pi.registerTool({
    name: "wish_record",
    label: "Record Wish",
    description:
      "Record one wish exactly as the user said it. A wish is an utterance to be explained: it carries no truth value, cannot be supported or refuted by evidence, and is never a goal. Only the explanations derived from it are judged.",
    parameters: Type.Object({
      raw: Type.String({ description: "The user's words, verbatim. Do not paraphrase or summarize." }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const wish = { id: newId("w"), raw: params.raw, at: new Date().toISOString() };
      append(stateFile(ctx.cwd), "wish", wish);
      return { content: [{ type: "text", text: "已登记 " + wish.id }], details: { wish } };
    },
  });

  pi.registerTool({
    name: "wish_explain",
    label: "Explain Wish",
    description:
      "Add one candidate explanation for a wish. An explanation IS a proposition: it has a truth value, it can be supported by evidence and refuted by better evidence. Use the same 'about' slot with different 'value' for explanations that cannot both hold.",
    parameters: Type.Object({
      wishId: Type.String({ description: "The wish this explanation is for." }),
      text: Type.String({ description: "What this explanation claims the wish means, in one sentence." }),
      about: Type.Optional(Type.String({ description: "The unknown slot this explanation fills, e.g. target-dir." })),
      value: Type.Optional(Type.String({ description: "The value this explanation gives that slot, e.g. desktop." })),
      predicts: Type.Optional(Type.String({ description: "What observable result would show this explanation is right." })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const ex = {
        id: newId("h"),
        wishId: params.wishId,
        text: params.text,
        about: params.about ?? null,
        value: params.value ?? null,
        predicts: params.predicts ?? null,
        at: new Date().toISOString(),
      };
      append(stateFile(ctx.cwd), "explanation", ex);
      return { content: [{ type: "text", text: "已登记解释 " + ex.id }], details: { explanation: ex } };
    },
  });

  pi.registerTool({
    name: "wish_evidence",
    label: "Wish Evidence",
    description:
      "Attach one piece of evidence to an explanation. Only kind=external with rc=0 can support an explanation; kind=self-report is recorded but never counts as support. Always pass the command you ran and its exit code.",
    parameters: Type.Object({
      explanationId: Type.String({ description: "The explanation this evidence is about." }),
      kind: Type.Union([Type.Literal("external"), Type.Literal("self-report")], {
        description: "external = a command ran and produced an artifact; self-report = someone claims it is done.",
      }),
      command: Type.String({ description: "The exact command, or how the evidence was obtained." }),
      rc: Type.Number({ description: "Exit code. 0 means success." }),
      artifact: Type.Optional(Type.String({ description: "Path or identifier of what the command produced." })),
      note: Type.Optional(Type.String({ description: "One line on what this shows." })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const ev = { id: newId("e"), ...params, at: new Date().toISOString() };
      append(stateFile(ctx.cwd), "evidence", ev);
      const counts = ev.kind === "external" && ev.rc === 0;
      return {
        content: [
          {
            type: "text",
            text: counts
              ? "已记为外部证据（可支持 " + ev.explanationId + "）"
              : "已记录，但不算支持（" + (ev.kind === "self-report" ? "自报" : "rc=" + ev.rc) + "）",
          },
        ],
        details: { evidence: ev, counts },
      };
    },
  });

  pi.registerTool({
    name: "wish_revise",
    label: "Revise Wish Ledger",
    description:
      "Retract an explanation or evidence entry with a reason. The reason is mandatory; dependents are recomputed by the argumentation engine, so anything that only stood on this entry falls out.",
    parameters: Type.Object({
      targetId: Type.String({ description: "Id of the explanation or evidence to retract." }),
      reason: Type.String({ description: "Why it is retracted. Required." }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      if (!String(params.reason ?? "").trim()) {
        return { content: [{ type: "text", text: "拒绝：撤回必须带理由。" }], details: { ok: false } };
      }
      append(stateFile(ctx.cwd), "revision", {
        id: newId("r"),
        targetId: params.targetId,
        reason: params.reason,
        at: new Date().toISOString(),
      });
      return { content: [{ type: "text", text: "已撤回 " + params.targetId + "：" + params.reason }], details: { ok: true } };
    },
  });

  pi.registerTool({
    name: "wish_status",
    label: "Wish Status",
    description:
      "Read the current wish ledger: the verbatim wish, each candidate explanation with its engine label, the verdict, and the ledger hash-chain state.",
    parameters: Type.Object({}),
    async execute(_id, _params, _signal, _onUpdate, ctx) {
      return { content: [{ type: "text", text: render(ctx.cwd) }], details: {} };
    },
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    const { state, verdict } = snapshot(ctx.cwd);
    if (!state.wishes.length) return undefined;
    const open = verdict.verdict !== "held";
    // 定义只在本次账本第一次用时注入一次：定义要完整，但不该每轮烧 token。
    const events = read(stateFile(ctx.cwd));
    const briefed = events.some((e) => e.kind === "briefing");
    if (!briefed) {
      append(stateFile(ctx.cwd), "briefing", { at: new Date().toISOString() });
    }
    const body = [
      ...(briefed ? [] : [DEFINITION, "", "工具：", TOOL_GUIDE, ""]),
      stateBlock(render(ctx.cwd)),
      "规则：愿望不是目标也不是假设，它不可判；只有 external+rc=0 才算证据；held 才交付，ambiguous 抛回用户，unresolved 不动手。",
      open
        ? "当前判定不是 held：不要宣称完成，也不要直接动手。先补候选解释或外部证据；同级冲突不裁决，只推进无冲突部分。"
        : "当前判定为 held：交付被外部证据支持的那条解释的产物，并把命令与 rc 写进交付说明。",
    ].join("\n");
    return { message: { customType: "wish-machine", content: body, display: false } };
  });

  // 无人值守：这一轮要结束前，判断该不该继续。
  // 有界（元理论：两轮无新证据即收场）——连续两次 settle 没有新增愿望/解释/证据，就不再续跑。
  pi.on("agent_before_settle", async (event, ctx) => {
    const { state, verdict } = snapshot(ctx.cwd);
    if (!state.wishes.length) return undefined;
    if (verdict.verdict === "held") return undefined;

    const events = read(stateFile(ctx.cwd));
    const progress = events.filter(
      (e) => e.kind === "wish" || e.kind === "explanation" || e.kind === "evidence",
    ).length;
    const last = events.filter((e) => e.kind === "settle").at(-1);
    const stalled = last && last.payload.progress === progress;
    const stallCount = stalled ? (last.payload.stallCount ?? 0) + 1 : 0;
    append(stateFile(ctx.cwd), "settle", {
      progress,
      stallCount,
      verdict: verdict.verdict,
      at: new Date().toISOString(),
    });
    if (stallCount >= 2) return undefined;

    return {
      continue: true,
      entries: [
        ...event.entries,
        {
          type: "custom_message",
          customType: "wish-machine",
          display: false,
          content:
            "判定仍是 " +
            verdict.verdict +
            "。继续：给现有解释补外部证据（命令 + rc + 产物），或提出新的候选解释。" +
            "在取得外部证据之前，不要宣称完成；同级冲突不裁决，只推进无冲突部分。",
        },
      ],
    };
  });
}
