// 配置文件：与 pi-goal 的 pi-goal.json 同构，放在 agent 目录（~/.pi/agent/pi-wish.json）。
// 读不到就用默认值；写坏了不崩，报 invalid 并继续用默认值。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const SETTINGS_FILE = "pi-wish.json";

export const DEFAULTS = {
  retryUsageLimits: false,
  defaultWaitDelayMs: 300000,
  continuationLimits: {
    automaticTurns: 200,
    noProgressTurns: 6,
  },
  requireArtifact: true,
};

export function settingsPath(agentDir) {
  return join(agentDir, SETTINGS_FILE);
}

function merge(base, over) {
  const out = { ...base, continuationLimits: { ...base.continuationLimits } };
  if (!over || typeof over !== "object") return out;
  for (const [k, v] of Object.entries(over)) {
    if (k === "continuationLimits" && v && typeof v === "object") {
      for (const [ck, cv] of Object.entries(v)) {
        if (typeof cv === "number" || cv === null) out.continuationLimits[ck] = cv;
      }
    } else if (k in base) {
      out[k] = v;
    }
  }
  return out;
}

export function loadSettings(agentDir) {
  const file = settingsPath(agentDir);
  if (!existsSync(file)) return { kind: "missing", settings: { ...DEFAULTS } };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    return { kind: "loaded", settings: merge(DEFAULTS, raw), file };
  } catch (err) {
    return { kind: "invalid", reason: String(err && err.message ? err.message : err), settings: { ...DEFAULTS }, file };
  }
}

export function saveSettings(agentDir, settings) {
  const file = settingsPath(agentDir);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(settings, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
  return file;
}
