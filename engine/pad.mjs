/** 押す場所（パッド）。エンジンは生のポインタ列だけを見る（DESIGN.md §3）。座標は 844×390 の論理座標。 */
import { PAD, HALF_W_VIEW, RIGHT_X0 } from "./constants.mjs";

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** パッドの矩形（x0 は半分の画面の左端）。 */
export function padRect(x0) {
  return { x: x0 + PAD.cx - PAD.hw, y: PAD.yBot - PAD.hh, w: PAD.hw * 2, h: PAD.hh };
}

/** ポインタ（論理座標）→ { u, p }。ptr が null（指を離した）なら { 0, 0 }。 */
export function padInput(ptr, x0 = 0) {
  if (!ptr) return { u: 0, p: 0 };
  let u = clamp((ptr.x - x0 - PAD.cx) / (PAD.hw * 0.9), -1, 1);
  if (Math.abs(u) < PAD.dead) u = 0;
  else u = (Math.sign(u) * (Math.abs(u) - PAD.dead)) / (1 - PAD.dead);
  const p = clamp((PAD.yBot - PAD.margin - ptr.y) / (PAD.hh - PAD.margin * 2), 0, 1);
  return { u, p };
}

/** padInput の逆: 指令 (u, p) を、指がいるべき位置（論理座標）にする。u は不感帯を飛ばして置く。 */
export function ptrFor(u, p, x0 = 0) {
  let ux = 0;
  if (u !== 0) ux = (Math.sign(u) * (Math.abs(u) * (1 - PAD.dead) + PAD.dead));
  return { x: x0 + PAD.cx + ux * PAD.hw * 0.9, y: PAD.yBot - PAD.margin - p * (PAD.hh - PAD.margin * 2) };
}

/** 半分の画面ごとの、指をつかまえる範囲（y ≥ 200）。 */
export function catchRect(x0) {
  return { x: x0, y: PAD.catchY, w: HALF_W_VIEW, h: 390 - PAD.catchY };
}

/** パッド 1 つぶんの指の状態。1 本だけつかむ（最初に触れた指。離すまで固定）。 */
export function createPad(x0) {
  const rect = catchRect(x0);
  const pad = {
    x0,
    id: null,
    ptr: null,
    down(id, x, y) {
      if (pad.id !== null) return false;
      if (x < rect.x || x >= rect.x + rect.w || y < rect.y || y > rect.y + rect.h) return false;
      pad.id = id;
      pad.ptr = { x, y };
      return true;
    },
    move(id, x, y) {
      if (id !== pad.id) return false;
      pad.ptr = { x, y };
      return true;
    },
    up(id) {
      if (id !== pad.id) return false;
      pad.id = null;
      pad.ptr = null;
      return true;
    },
    release() {
      pad.id = null;
      pad.ptr = null;
    },
    input() {
      return padInput(pad.ptr, pad.x0);
    },
  };
  return pad;
}

/** ポインタ列（{type:"down"|"move"|"up"|"cancel", id, x, y}）を、パッドの並びへ振り分ける。 */
export function routeEvents(pads, events) {
  if (!events) return;
  for (const e of events) {
    if (e.type === "down") {
      for (const p of pads) if (p && p.down(e.id, e.x, e.y)) break;
    } else if (e.type === "move") {
      for (const p of pads) if (p) p.move(e.id, e.x, e.y);
    } else if (e.type === "up" || e.type === "cancel") {
      for (const p of pads) if (p) p.up(e.id);
    }
  }
}

export { RIGHT_X0, HALF_W_VIEW };
