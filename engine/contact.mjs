/** 山車どうしのぶつかり（DESIGN.md §6.6）。自分の山車にだけ適用する。ぶつかった側の速さは必ず下がる。 */
import { K, BUMP_DIST } from "./constants.mjs";
import { kappaAt } from "./course.mjs";

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const PEN_CAP = 1.5;

function resolve(me, nx, ny, pen, behind, ov, sc) {
  const v0 = me.v;
  me.s += (nx * pen * 0.5) / sc;
  me.d += ny * (pen * 0.5 + 0.15);
  const rel = Math.max(0, me.v - ov);
  me.v = behind
    ? Math.max(0, me.v - 0.5 * rel) * K.bumpV
    : me.v * K.bumpV + Math.min(0.25 * Math.max(0, ov - me.v), (1 - K.bumpV) * me.v);
  if (me.v > v0) me.v = v0; // 当たって速くなることはない
  me.psi = clamp(me.psi + ny * 0.14, -1, 1);
  me.bcd = K.bumpCd;
  if (me.t - me.lastBump > 1.0) me.bumps++;
  me.lastBump = me.t;
}

/** 自分と相手（ゴースト）が近ければ自分に適用して、相手へ知らせる内容を返す。なければ null。 */
export function bumpSelf(me, other, course) {
  const sc = 1 - kappaAt(course, me.s) * me.d;
  const dx = (me.s - other.s) * sc;
  const dy = me.d - other.d;
  const dd = Math.hypot(dx, dy);
  if (dd >= BUMP_DIST) return null;
  if (me.bcd > 0) return null; // 同じ接触は一度だけ
  const nx = dd > 1e-6 ? dx / dd : 0;
  const ny = dd > 1e-6 ? dy / dd : me.d <= other.d ? -1 : 1;
  const pen = BUMP_DIST - dd;
  const behind = me.s < other.s;
  const info = { nx: -nx, ny: -ny, pen, behind: !behind, ov: me.v };
  resolve(me, nx, ny, pen, behind, other.v, sc);
  return info;
}

/** 相手から届いた「当たった」知らせを、自分に一度だけ適用する。0.45秒以内なら無視（false）。 */
export function bumpFromMsg(me, msg, course) {
  if (me.bcd > 0) return false;
  if (!msg) return false;
  const nx = Number(msg.nx);
  const ny = Number(msg.ny);
  const pen = Number(msg.pen);
  const ov = Number(msg.ov);
  if (![nx, ny, pen, ov].every(Number.isFinite)) return false;
  const sc = 1 - kappaAt(course, me.s) * me.d;
  const len = Math.hypot(nx, ny);
  const ux = len > 1e-6 ? nx / len : 0;
  const uy = len > 1e-6 ? ny / len : 0;
  resolve(me, ux, uy, clamp(pen, 0, PEN_CAP), !!msg.behind, clamp(ov, 0, 14), sc);
  return true;
}
