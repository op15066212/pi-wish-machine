export const MODES = { ACTIVE: "active", PAUSED: "paused" };

// 当前模式：读最后一条 mode 事件；没有就是 undefined（等于没有活跃愿望）。
export function currentMode(events) {
  const last = events.filter((e) => e.kind === "mode").at(-1);
  return last ? last.payload : undefined;
}
