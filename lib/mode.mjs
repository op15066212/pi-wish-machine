// 模式常量：全仓只用这几个值，不再散字面量（"cleared"/"idle" 曾散落在 index.ts 里）。
export const MODES = {
  IDLE: "idle",
  ACTIVE: "active",
  PAUSED: "paused",
  CLEARED: "cleared",
};

// 当前模式：读最后一条 mode 事件；没有就是 undefined（等于没有活跃愿望）。
export function currentMode(events) {
  const last = events.filter((e) => e.kind === "mode").at(-1);
  return last ? last.payload : undefined;
}
