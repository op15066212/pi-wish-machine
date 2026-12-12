// @ts-nocheck —— 核心是 lib/*.mjs（JSDoc 类型），运行时才是真值；这里不复制第二份类型。
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { join } from "node:path";
import { appendEvent, loadEvents, verifyEvents } from "../../../lib/store.mjs";
import { currentHashes, judge, pureWish, reduce, resolveText, resolveHash } from "../../../lib/wish.mjs";
import { addConstraint, constraintBlock, effectiveConstraints } from "../../../lib/constraint.mjs";
import { MODES, currentMode } from "../../../lib/mode.mjs";
import { loadSettings } from "../../../lib/config.mjs";
import { DEFINITION, TOOL_GUIDE, stateBlock } from "../../../lib/prompt.mjs";
import { randomUUID } from "node:crypto";

const newId = (p) => p + "_" + randomUUID().slice(0, 8);

function snapshot(ctx, pi) {
  const events = loadEvents(pi, ctx);
  const chain = verifyEvents(events);
  const state = reduce(events);
  const rootId = currentMode(events)?.rootId ?? state.wishes.at(-1)?.rootId ?? state.wishes.at(-1)?.id;
  // Keep history for display, never for a different wish's inference or delivery.
  const wishes = state.wishes.filter((w) => (w.rootId ?? w.id) === rootId);
  const ids = new Set(wishes.map((w) => w.id));
  const explanations = state.explanations.filter((ex) => ids.has(ex.wishId));
  const owners = new Set(explanations.map((ex) => ex.id));
  const belongs = (entry) => owners.has(entry.explanationId);
  const scoped = { wishes, explanations, evidence: state.evidence.filter(belongs), confirmations: state.confirmations.filter(belongs) };
  return { events, chain, state, scoped, rootId, verdict: judge(scoped) };
}

function recordWish(pi, ctx, raw, tokenBudget = 0) {
  const id = newId("w");
  const at = new Date().toISOString();
  const replaces = currentMode(loadEvents(pi, ctx))?.rootId ?? null;
  const wish = { id, rootId: id, raw, replaces, at };
  appendEvent(pi, ctx, "wish", wish);
  appendEvent(pi, ctx, "mode", { mode: MODES.ACTIVE, wishId: id, rootId: id, tokenBudget, turns: 0, at });
  return wish;
}

// 用编号而不是 id：账本里显示 [1] [2]，命令里就说 1、2——没人记得住 w_a1b2c3d4。
function nthWish(state, n) {
  const idx = Number(String(n).trim());
  if (!Number.isInteger(idx) || idx < 1) return null;
  const activeRoot = state.wishes.at(-1)?.rootId ?? null;
  const ws = state.wishes.filter((w) => (w.rootId ?? w.id) === activeRoot);
  const { pure } = pureWish(ws);
  return pure[idx - 1] ?? null;
}

// 状态栏一行（pi-goal 的 Statusline 用法）：模式 · 判定 · 轮数 · 预算。
// 没愿望就返回 undefined，调用方据此把状态栏清掉。
export const STATUS_KEY = "wish";

// 界面上只放短句：账本里存全文，显示按列宽截断。
// 按列宽而不是字符数——中文占 2 列，按字符算会在终端里宽一倍、撑爆一行。
const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;

export function displayWidth(text) {
  let w = 0;
  for (const ch of String(text ?? "")) w += WIDE.test(ch) ? 2 : 1;
  return w;
}

export function brief(text, maxCols = 40) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  let out = "";
  let w = 0;
  for (const ch of s) {
    const c = WIDE.test(ch) ? 2 : 1;
    if (w + c > maxCols - 1) return out + "…";
    out += ch;
    w += c;
  }
  return out;
}

export function statusLine(ctx, pi) {
  const { state, verdict } = snapshot(ctx, pi);
  const mode = currentMode(loadEvents(pi, ctx));
  if (!mode || !state.wishes.length) return undefined;
  const head = state.wishes.filter((w) => (w.rootId ?? w.id) === mode.rootId).at(-1);
  const parts = ["愿望·" + brief(head?.raw ?? "", 14), mode.mode];
  // 判定词与计数合并成一个 token，避免出现「held · held 1」这种重复。
  const n = verdict.held.length || verdict.undecided.length;
  parts.push(n ? verdict.verdict + " " + n : verdict.verdict);
  if (verdict.stale?.length) parts.push("stale " + verdict.stale.length);
  if (mode.tokenBudget) parts.push(mode.tokenBudget + "t");
  parts.push("轮 " + (mode.turns ?? 0));
  return parts.join(" · ");
}

function render(ctx, pi) {
  const { events, state, verdict, chain, scoped, rootId: active } = snapshot(ctx, pi);
  if (!state.wishes.length) return "还没有愿望。用 /wish <原话> 登记一条。";
  const lines = [];
  // 只详细展开「当前活跃愿望」；历史愿望各占一行，避免账本越看越长。
  const rows = new Map(verdict.rows.map((row) => [row.id, row]));
  const stale = new Set(verdict.stale?.map((ex) => ex.id));
  const evidenceById = new Map(scoped.evidence.map((ev) => [ev.id, ev]));
  const unsupported = new Map();
  for (const ev of scoped.evidence) {
    if (ev.kind === "external" && ev.rc === 0) continue;
    if (!unsupported.has(ev.explanationId)) unsupported.set(ev.explanationId, []);
    unsupported.get(ev.explanationId).push(ev);
  }
  const groups = new Map();
  for (const w of state.wishes) {
    const key = w.rootId ?? w.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(w);
  }
  const history = [...groups.keys()].filter((k) => k !== active);
  for (const k of history) groups.delete(k);
  for (const [rootId, ws] of groups) {
    const { pure, revoked } = pureWish(ws);
    // 愿望 id 必须露出来：不然提解释、记证据时没有可引用的名字，绑错到历史愿望上也没人发现。
    lines.push("愿望 · " + rootId + "（逐字原话，共 " + ws.length + " 句；生效 " + pure.length + " 句）：");
    // 账本行按 60 字截断：原话全文仍逐字存在 events 里，界面只防止撑爆。
    pure.forEach((w, i) => lines.push("  [" + (i + 1) + "] " + brief(w.raw, 60)));
    for (const w of revoked) lines.push("  × 已废止：" + brief(w.raw, 60) + (w.corrects ? "（被之后的话取代）" : ""));
    lines.push("求解用原文（唯一）：");
    // 求解原文按列宽截断：全文逐字在 events 里，界面一行不越过 80 列。
    const solved = resolveText(pure);
    for (const line of solved.split("\n")) lines.push("  | " + brief(line, 74));
    if (displayWidth(solved) > 74 || solved.includes("\n")) {
      lines.push("  （原文 " + displayWidth(solved) + " 列，界面已截断；账本里是逐字全文）");
    }
    const exs = scoped.explanations;
    if (!exs.length) {
      lines.push("  解释：无 —— 未消解，先提出候选解释，不要直接动手。");
      if (state.explanations.length) lines.push("  注意：有 " + state.explanations.length + " 条解释绑在别的愿望上，不参与当前判定。");
      continue;
    }
    for (const ex of exs) {
      const row = rows.get(ex.id);
      const isStale = stale.has(ex.id);
      const label = isStale ? "stale" : (row?.label ?? "none");
      lines.push("  " + label.padEnd(5) + " " + ex.id + "  " + brief(ex.text, 58) + (isStale ? "（原文已变，需重新确认）" : ""));
      for (const evId of row?.evidence ?? []) {
        const ev = evidenceById.get(evId);
        if (!ev) continue;
        lines.push(
          "        证据 " + ev.id + "  $" + ev.command + "  rc=" + ev.rc + (ev.artifact ? "  产物 " + ev.artifact : "  产物（未记）"),
        );
      }
      const selfReported = unsupported.get(ex.id) ?? [];
      for (const ev of selfReported) {
        lines.push("        不算支持 " + ev.id + "  " + (ev.kind === "self-report" ? "自报" : "rc=" + ev.rc));
      }
    }
  }
  lines.push("判定：" + verdict.verdict + "（held " + verdict.held.length + " / undecided " + verdict.undecided.length + "）");
  if (history.length) {
    // 新 /wish 会替换当前愿望（和 /goal 一样）：旧的就标成被哪一版替换，而不是笼统的「历史」。
    const parts = history.map((rootId) => {
      const ws = state.wishes.filter((w) => (w.rootId ?? w.id) === rootId);
      const byWhom = state.wishes.find((w) => w.replaces === rootId);
      const label = ws[0]?.raw ?? rootId;
      return "「" + label + "」" + (byWhom ? "（被 " + byWhom.id + " 替换）" : "");
    });
    lines.push("已被替换的愿望：" + parts.join("、"));
  }
  lines.push("账本：" + chain.count + " 条" + (chain.ok ? "，哈希链自检通过" : "，哈希链断开在第 " + chain.at + " 条"));
  return lines.join("\n");
}

export default function wishMachine(pi: ExtensionAPI) {
  // /wish 命令族，与 pi-goal 的 /goal 同构：
  //   /wish                                  管理当前愿望（显示摘要）
  //   /wish status                           报告当前愿望与进展
  //   /wish [--tokens N] <原话>               开始一段自动工作
  //   /wish amend [--tokens N] <原话>         追加更正（原话不删，旧解释仍可查）
  //   /wish pause                            暂停，不再续跑
  //   /wish resume                           恢复
  //   /wish clear | /wish stop               清除当前愿望与待续跑
  pi.registerCommand("wish", {
    description: "管理当前愿望：/wish [status|amend|pause|off|resume|on|clear|stop] [--tokens N] [原话]",
    handler: async (args, ctx) => {
      // 参数规则对齐 pi-goal：--tokens 必须在原话之前，支持 100k / 1.5m；
      // 原话只 trim 两端，内部的引号、换行、空格原样保留；上限 4000 字符。
      const parseBudget = (s) => {
        const m = /--tokens\s+([0-9]+(?:\.[0-9]+)?)([km])?\b/i.exec(s);
        if (!m) return undefined;
        const n = Number(m[1]) * (m[2] ? (m[2].toLowerCase() === "k" ? 1000 : 1_000_000) : 1);
        return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
      };
      const raw0 = String(args ?? "");
      const budget0 = parseBudget(raw0);
      const rest = raw0.replace(/--tokens\s+[0-9]+(?:\.[0-9]+)?[km]?\b/i, "").trim();
      const [head, ...tail] = rest.split(/\s+/);
      const body = tail.join(" ").trim();
      const rawEdge = String(args ?? "").replace(/--tokens\s+[0-9]+(?:\.[0-9]+)?[km]?\b/i, "").trim();
      const WISH_MAX = 4000;
      const tooLong = (s) => s.length > WISH_MAX;
      const events0 = loadEvents(pi, ctx);
      const state = reduce(events0);
      const mode = currentMode(events0) ?? { mode: MODES.IDLE };

      const setMode = (next) => {
        appendEvent(pi, ctx, "mode", { ...next, at: new Date().toISOString() });
        refreshStatus();
      };
      // 只在有 TUI 时提示与刷状态栏；RPC / print 模式完全静默，不弹任何东西打扰使用者。
      const refreshStatus = () => {
        if (!ctx.hasUI) return;
        // 宿主版本可能没有状态栏 API：有就刷，没有就当没有。
        if (typeof ctx.ui?.setStatus === 'function') ctx.ui.setStatus(STATUS_KEY, statusLine(ctx, pi) ?? undefined);
      };
      const say = (t, level = "info") => {
        if (ctx.hasUI) ctx.ui.notify(t, level);
        refreshStatus();
      };

      // 开工消息：告诉模型「已经登记了，别再登记一遍」，然后把流程推下去。
      // 用 pi.sendUserMessage——这是 pi-goal 启动/续跑用的同一个入口，不自造循环。
      const kickoff = (wish) => {
        const prompt = [
          "[wish-machine] 愿望已登记：" + wish.id + "。不要重新登记它，也不要改写原话。",
          "原话：「" + wish.raw + "」",
          "",
          "现在按愿望流程走：",
          "1 用 wish_explain 提 2-3 条候选解释（同一 about 用不同 value 表示互斥）；",
          "2 对每条解释用 wish_evidence 记外部证据：命令 + 退出码 + 产物，rc=0 才算支持，自报不算；",
          "3 wish_status 看判定：held 才交付那条解释的产物；ambiguous 把岔口抛回用户；unresolved 继续取证。",
        ].join("\n");
        // 关键：不要传 deliverAs: "followUp"。followUp 是「排在当前这一轮后面」，
        // 命令 handler 跑完时已经没有轮次可等了，消息只会躺着不动——这正是「用了 /wish 不开始」的原因。
        // 不传 deliverAs 才会真的起一轮。
        Promise.resolve(pi.sendUserMessage(prompt)).catch(() => {});
      };

      // 追加一句原话：relation=refines 只是补充，supersedes 则废止 corrects 指向的那句。
      const addWish = ({ raw, relation, corrects, note }) => {
        const id = newId("w");
        const wish = {
          id,
          rootId: mode.rootId ?? mode.wishId ?? id,
          raw,
          relation,
          corrects,
          at: new Date().toISOString(),
        };
        appendEvent(pi, ctx, "wish", wish);
        setMode({
          mode: MODES.ACTIVE,
          wishId: wish.id,
          rootId: wish.rootId,
          tokenBudget: budget0 ?? mode.tokenBudget,
          turns: mode.turns ?? 0,
        });
        if (note) say(note + " " + id + "（所有原话都保留在账本里）。", "info");
        return wish;
      };

      if (!rest) {
        const text =
          render(ctx, pi) + "\n模式：" + mode.mode + (mode.tokenBudget ? "，预算 " + mode.tokenBudget + " tokens" : "");
        say(text, "info");
        // 命令的返回值会被 pi 丢弃（await command.handler(...) 不取返回），真正给 RPC 的只有工具。
        return;
      }

      switch (head) {
        case "status": {
          if (body) {
            say("status 不接受参数：" + body + "。要看愿望用 /wish，要改原话用 /wish amend。", "warn");
            return;
          }
          // 同时 notify（TUI）与 return（RPC / print 模式拿得到文本）。
          const text =
            render(ctx, pi) +
            "\n模式：" + mode.mode +
            (mode.tokenBudget ? "，预算 " + mode.tokenBudget : "") +
            "\n续跑轮数：" + (mode.turns ?? 0);
          say(text, "info");
          return;
        }
        case "pause":
        case "off": {
          if (body) {
            say("pause 不接受参数。", "warn");
            return;
          }
          if (mode.mode !== MODES.ACTIVE) {
            say("当前没有进行中的愿望（模式：" + mode.mode + "）。", "warn");
            return;
          }
          setMode({ mode: MODES.PAUSED, wishId: mode.wishId, rootId: mode.rootId, tokenBudget: mode.tokenBudget, turns: mode.turns ?? 0 });
          say("已暂停：" + mode.wishId + "。账本保留，/wish resume 继续。", "info");
          return;
        }
        case "resume":
        case "on": {
          if (body) {
            say("resume 不接受参数。", "warn");
            return;
          }
          if (mode.mode !== MODES.PAUSED) {
            say("没有可恢复的愿望（模式：" + mode.mode + "）。", "warn");
            return;
          }
          // 恢复算新的一段：续跑轮数清零，否则一旦到过上限，之后每次恢复都会立刻又到上限。
          setMode({ mode: MODES.ACTIVE, wishId: mode.wishId, rootId: mode.rootId, tokenBudget: mode.tokenBudget, turns: 0 });
          say("已恢复：" + mode.wishId + "（续跑轮数从 0 重新算）。", "info");
          return;
        }
        case "clear":
        case "stop": {
          if (body) {
            say("clear / stop 不接受参数（清的是当前愿望，不是别的在跑的东西）。", "warn");
            return;
          }
          setMode({ mode: MODES.CLEARED, wishId: mode.wishId ?? null, rootId: mode.rootId ?? null });
          say("已清除当前愿望与待续跑。账本仍保留，可用 /wish status 查历史。", "info");
          return;
        }
        // 约束：不是愿望，也是证据，也可废止。存全局，管「我这个人怎么干活」。
        case "keep": {
          const raw = body.replace(/^keep\s*/, "").trim();
          if (!raw) {
            say("用法：/wish keep <一句约束>，例如 /wish keep 别动 C 盘", "warn");
            return;
          }
          const id = newId("c");
          addConstraint(getAgentDir(), { id, raw });
          say("已记住约束 " + id + "：" + raw);
          return;
        }
        case "drop": {
          const { effective } = effectiveConstraints(getAgentDir());
          if (!body) {
            say(
              effective.length
                ? "用法：/wish drop <第几条>\n" + effective.map((c, i) => "  [" + (i + 1) + "] " + brief(c.raw, 40)).join("\n")
                : "没有生效的约束。",
              "warn",
            );
            return;
          }
          // 用户说编号（[1] [2]），也接受原文片段；不接受内部 id。
          const key = body.trim();
          const asIndex = Number(key);
          const target =
            Number.isInteger(asIndex) && asIndex >= 1
              ? effective[asIndex - 1] ?? null
            : (() => {
                // 片段匹配必须唯一：命中多条时不能猜，让用户改用编号。
                const hits = effective.filter((c) => c.raw.includes(key));
                return hits.length === 1 ? hits[0] : null;
              })();
          if (!target) {
            say("没有找到这条约束：" + key + "。用 /wish keeps 看编号。", "warn");
            return;
          }
          addConstraint(getAgentDir(), {
            id: newId("c"),
            raw: "废止：" + target.raw,
            relation: "supersedes",
            corrects: target.id,
          });
          say("已废止约束「" + target.raw + "」（记录保留，可查）");
          return;
        }
        case "keeps": {
          const { effective } = effectiveConstraints(getAgentDir());
          say(
            effective.length
              ? effective.map((c, i) => "[" + (i + 1) + "] " + c.raw).join("\n")
              : "没有生效的约束。用 /wish keep <一句> 记一条。",
          );
          return;
        }
        // amend：只是补充，旧话继续生效。
        case "amend":
        case "add": {
          if (!body) {
            say("用法：/wish amend [--tokens N] <补充或更正的原话>", "warn");
            return;
          }
          if (mode.mode === MODES.IDLE || mode.mode === MODES.CLEARED) {
            say("没有可承接的愿望，先 /wish <原话>。", "warn");
            return;
          }
          if (tooLong(body)) {
            say("补充 " + body.length + " 字，超过 " + WISH_MAX + " 字上限。", "warn");
            return;
          }
          addWish({ raw: body, relation: "refines", corrects: mode.wishId ?? null, note: "已追加补充" });
          return;
        }
        default: {
          const raw = rest;
          const budget = budget0;
          // 原话就是「待解释的证据」，所以只 trim 两端，里面怎么写的就怎么存。
          if (tooLong(raw)) {
            say("原话 " + raw.length + " 字，超过 " + WISH_MAX + " 字上限。长内容请写进文件，愿望里只留一句指向它。", "warn");
            return;
          }
          const wish = recordWish(pi, ctx, raw, budget);
          refreshStatus();
          // 通知只放一行摘要：全文在账本里，用 /wish status 看。
          const replaced = wish.replaces ? "（替换了上一版）" : "";
          say("已开始 · 「" + brief(raw, 24) + "」" + replaced + (budget ? " · 预算 " + budget : ""));
          // 照 pi-goal 的 kickoff：登记完立刻开工，不等用户再催一句。
          kickoff(wish);
        }
      }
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
      const wish = recordWish(pi, ctx, params.raw);
      return { content: [{ type: "text", text: "已登记 " + wish.id }], details: { wish } };
    },
  });

  pi.registerTool({
    name: "wish_explain",
    label: "Explain Wish",
    description:
      "Add one candidate explanation for a wish. An explanation IS a proposition: it has a truth value, it can be supported by evidence and refuted by better evidence. Use the same 'about' slot with different 'value' for explanations that cannot both hold.",
    parameters: Type.Object({
      // 不给就绑当前活跃愿望：省得调用方漏传，产出一条谁也看不见的孤立解释。
      wishId: Type.Optional(Type.String({ description: "The wish this explanation is for. Omit to attach it to the current active wish." })),
      text: Type.String({ description: "What this explanation claims the wish means, in one sentence." }),
      about: Type.Optional(Type.String({ description: "The unknown slot this explanation fills, e.g. target-dir." })),
      value: Type.Optional(Type.String({ description: "The value this explanation gives that slot, e.g. desktop." })),
      predicts: Type.Optional(Type.String({ description: "What observable result would show this explanation is right." })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const state0 = reduce(loadEvents(pi, ctx));
      const hashes = currentHashes(state0.wishes);
      // 没有 mode（没走 /wish，模型直接调工具）时退化为最近一个愿望，与 render 的兜底一致；
      // 否则解释会挂成 wishId=null 的孤立节点：status 里看不见，也永远变不成 stale。
      const wid =
        params.wishId ?? currentMode(loadEvents(pi, ctx))?.wishId ?? state0.wishes.at(-1)?.id ?? null;
      // currentHashes 按 rootId 建索引；wishId 可能是某一版 id，也可能是 rootId，两种都要能取到。
      const owner = state0.wishes.find((w) => w.id === wid) ?? state0.wishes.find((w) => (w.rootId ?? w.id) === wid);
      const hashKey = owner?.rootId ?? owner?.id ?? wid;
      const ex = {
        id: newId("h"),
        wishId: wid,
        text: params.text,
        about: params.about ?? null,
        value: params.value ?? null,
        predicts: params.predicts ?? null,
        // 记下这条解释是基于哪一版求解原文提出的；原文一变它就 stale。
        basedOn: hashKey ? hashes.get(hashKey) ?? null : null,
        at: new Date().toISOString(),
      };
      appendEvent(pi, ctx, "explanation", ex);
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
      // 证据必须挂在存在的解释上：挂错地方以前是静默无效（理论里被跳过），现在直接报错。
      const state = reduce(loadEvents(pi, ctx));
      const target = state.explanations.find((x) => x.id === params.explanationId);
      if (!target) {
        return {
          content: [
            { type: "text", text: "找不到这条解释：" + params.explanationId + "。先用 wish_explain 登记，或 wish_status 看现有解释。" },
          ],
          details: { ok: false },
        };
      }
      const ev = { ...params, id: newId("e"), at: new Date().toISOString() };
      appendEvent(pi, ctx, "evidence", ev);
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
    name: "wish_confirm",
    label: "Confirm Explanation",
    description:
      "After the user adds or changes something, an explanation becomes stale. If it still holds, call this to rebind it to the current solve-text: it takes part in judging again. It does not rewrite history, it appends one confirmation.",
    parameters: Type.Object({
      explanationId: Type.String({ description: "The stale explanation to rebind." }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const state = reduce(loadEvents(pi, ctx));
      const ex = state.explanations.find((x) => x.id === params.explanationId);
      if (!ex) {
        return { content: [{ type: "text", text: "找不到这条解释：" + params.explanationId }], details: { ok: false } };
      }
      const basedOn = currentHashes(state.wishes).get(ex.wishId) ?? null;
      appendEvent(pi, ctx, "confirmation", {
        id: newId("f"),
        explanationId: ex.id,
        basedOn,
        at: new Date().toISOString(),
      });
      return {
        content: [{ type: "text", text: "已重新确认 " + ex.id + "，绑定当前求解原文 " + (basedOn ?? "（无）") }],
        details: { ok: true, basedOn },
      };
    },
  });

  pi.registerTool({
    name: "wish_amend",
    label: "Amend Wish",
    description:
      "Append what the user just said to the current wish, verbatim. Use supersedes when the new words change what the wish means (改口): pass the number shown in the ledger ([1], [2]) or a distinctive fragment of the old line; that line then leaves the solve-text but stays in the ledger. Leave supersedes out when the words only add to it.",
    parameters: Type.Object({
      raw: Type.String({ description: "The user's words, verbatim." }),
      supersedes: Type.Optional(
        Type.String({ description: "Which earlier line this replaces: its number as shown in the ledger, or a distinctive fragment of it." }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const state = reduce(loadEvents(pi, ctx));
      const activeRoot = state.wishes.at(-1)?.rootId ?? null;
      const ws = state.wishes.filter((w) => (w.rootId ?? w.id) === activeRoot);
      if (!ws.length) {
        return { content: [{ type: "text", text: "还没有愿望，先用 wish_record 登记原话。" }], details: { ok: false } };
      }
      const { pure } = pureWish(ws);
      let target = null;
      if (params.supersedes) {
        const key = String(params.supersedes).trim();
        const asIndex = Number(key);
        target = Number.isInteger(asIndex) && asIndex >= 1
          ? pure[asIndex - 1] ?? null
          : pure.find((w) => w.raw.includes(key)) ?? null;
        if (!target) {
          return {
            content: [{ type: "text", text: "没有找到要废止的那句：" + key + "。当前编号：" + pure.map((w, i) => "[" + (i + 1) + "] " + w.raw).join(" / ") }],
            details: { ok: false },
          };
        }
      }
      const id = newId("w");
      const wish = {
        id,
        rootId: activeRoot,
        raw: params.raw,
        relation: target ? "supersedes" : "refines",
        corrects: target ? target.id : null,
        at: new Date().toISOString(),
      };
      appendEvent(pi, ctx, "wish", wish);
      appendEvent(pi, ctx, "mode", {
        mode: MODES.ACTIVE,
        wishId: id,
        rootId: activeRoot,
        tokenBudget: currentMode(loadEvents(pi, ctx))?.tokenBudget,
        turns: 0,
        at: new Date().toISOString(),
      });
      return {
        content: [{ type: "text", text: (target ? "已废止第 " + params.supersedes + " 句并追加 " : "已追加 ") + id }],
        details: { wish, superseded: target },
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
      appendEvent(pi, ctx, "revision", {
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
      return { content: [{ type: "text", text: render(ctx, pi) }], details: {} };
    },
  });

  // 交付出口：照 pi-goal 的 goal_complete —— 不是「模型说完成就算完成」，
  // 而是引擎判定 held 才允许交付；判定不是 held 一律拒，并把当前判定说清楚。
  pi.registerTool({
    name: "wish_deliver",
    label: "Deliver Wish Outcome",
    description:
      "Deliver the outcome of the held explanation. Allowed only when wish_status shows verdict held: the argumentation engine re-judges on every call, so self-reported completion is rejected. Pass wishId only to reject stale turns; omit it to use the current wish.",
    parameters: Type.Object({
      wishId: Type.Optional(
        Type.String({ description: "The current wish id shown in the ledger. Used only to reject stale deliveries from older turns." }),
      ),
      summary: Type.String({
        minLength: 1,
        maxLength: 2000,
        description: "What was delivered, and which command + rc + artifact proved it. Not for partial progress or unverified work.",
      }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const { state, verdict } = snapshot(ctx, pi);
      const mode = currentMode(loadEvents(pi, ctx));
      const reject = (why) => ({
        content: [{ type: "text", text: "拒绝交付：" + why + "\n\n" + render(ctx, pi) }],
        details: { delivered: false, reason: why },
        isError: true,
      });

      if (!mode || mode.mode === MODES.CLEARED) return reject("没有活跃愿望。");
      const wid = params.wishId ?? mode.wishId;
      if (wid !== mode.wishId && wid !== mode.rootId) {
        return reject("wishId " + wid + " 不是当前愿望（防旧轮次误报）。");
      }
      if (verdict.verdict !== "held") {
        return reject("判定是 " + verdict.verdict + "（held " + verdict.held.length + " / undecided " + verdict.undecided.length + "），只有 held 才能交付。");
      }

      const held = verdict.held.map((h) => h.id);
      const summary = String(params.summary ?? "").trim();
      appendEvent(pi, ctx, "deliver", {
        wishId: mode.wishId,
        verdict: verdict.verdict,
        held,
        summary,
        at: new Date().toISOString(),
      });
      // setMode/say 是命令 handler 内的局部函数，工具作用域里没有：直接写事件。
      appendEvent(pi, ctx, "mode", { mode: MODES.CLEARED, wishId: mode.wishId, rootId: mode.rootId });
      if (ctx.hasUI) ctx.ui.notify("已交付 · " + held.length + " 条 held 解释", "info");

      return {
        content: [
          {
            type: "text",
            text: "已交付（判定 held，" + held.length + " 条解释站住）：" + held.join("、") + "\n\n" + summary,
          },
        ],
        details: { delivered: true, held, summary },
      };
    },
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    const { state, verdict } = snapshot(ctx, pi);
    if (!state.wishes.length) return undefined;
    const open = verdict.verdict !== "held";
    // 定义只在本次账本第一次用时注入一次：定义要完整，但不该每轮烧 token。
    const events = loadEvents(pi, ctx);
    const briefed = events.some((e) => e.kind === "briefing");
    if (!briefed) {
      appendEvent(pi, ctx, "briefing", { at: new Date().toISOString() });
    }
    const body = [
      ...(briefed ? [] : [DEFINITION, "", "工具：", TOOL_GUIDE, ""]),
      constraintBlock(getAgentDir()),
      stateBlock(render(ctx, pi)),
      "规则：愿望不是目标也不是假设，它不可判；只有 external+rc=0 才算证据；held 才交付，ambiguous 抛回用户，unresolved 不动手。",
      open
        ? "当前判定不是 held：不要宣称完成，也不要直接动手。先补候选解释或外部证据；同级冲突不裁决，只推进无冲突部分。"
        : "当前判定为 held：交付被外部证据支持的那条解释的产物，并把命令与 rc 写进交付说明。",
    ].join("\n");
    // 这条 message 是 persistent：每轮都新加一条就会越积越长，也会让前缀缓存每轮都变。
    // 所以内容没变就不再注入一次——同一份摘要只进一次上下文。
    // 指纹只算业务状态（愿望/解释/证据/模式/约束），不算 injection / settle 这类记账事件——
    // 否则「注入」本身改变了账本，摘要跟着变，就再注入一次，无限循环。
    const fingerprint = resolveHash(
      JSON.stringify([
        state.wishes,
        state.explanations,
        state.evidence,
        state.revisions,
        currentMode(events),
        effectiveConstraints(getAgentDir()).effective,
      ]),
    );
    const lastInjection = events.filter((e) => e.kind === "injection").at(-1);
    if (lastInjection && lastInjection.payload.fingerprint === fingerprint) return undefined;
    appendEvent(pi, ctx, "injection", { fingerprint, at: new Date().toISOString() });
    return { message: { customType: "wish-machine", content: body, display: false } };
  });

  // 无人值守：这一轮要结束前，判断该不该继续。
  // 有界（元理论：两轮无新证据即收场）——连续两次 settle 没有新增愿望/解释/证据，就不再续跑。
  // 会话开始时把状态栏接上：不然重启 pi 之后状态栏一直是空的，用户以为扩展没加载。
  pi.on("session_start", async (_event, ctx) => {
    if (!ctx.hasUI) return;
    if (typeof ctx.ui?.setStatus !== "function") return;
    ctx.ui.setStatus(STATUS_KEY, statusLine(ctx, pi) ?? undefined);
  });

  pi.on("agent_before_settle", async (event, ctx) => {
    const { state, verdict } = snapshot(ctx, pi);
    if (!state.wishes.length) return undefined;
    const events = loadEvents(pi, ctx);
    const mode = currentMode(events);
    // 只有 active 才续跑：paused / cleared / 从未开始，一律不动。
    if (!mode || mode.mode !== MODES.ACTIVE) return undefined;
    if (verdict.verdict === "held") return undefined;
    const { settings } = loadSettings(getAgentDir());
    const limits = settings.continuationLimits;
    const turns = mode.turns ?? 0;
    if (limits.automaticTurns !== null && turns >= limits.automaticTurns) return undefined;
    const progress = events.filter(
      (e) => e.kind === "wish" || e.kind === "explanation" || e.kind === "evidence",
    ).length;
    const last = events.filter((e) => e.kind === "settle").at(-1);
    const stalled = last && last.payload.progress === progress;
    const stallCount = stalled ? (last.payload.stallCount ?? 0) + 1 : 0;
    appendEvent(pi, ctx, "settle", {
      progress,
      stallCount,
      verdict: verdict.verdict,
      at: new Date().toISOString(),
    });
    if (limits.noProgressTurns !== null && stallCount >= limits.noProgressTurns) {
      appendEvent(pi, ctx, "mode", { mode: MODES.PAUSED, wishId: mode.wishId, tokenBudget: mode.tokenBudget, turns, at: new Date().toISOString() });
      return undefined;
    }
    appendEvent(pi, ctx, "mode", { ...mode, turns: turns + 1, at: new Date().toISOString() });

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
