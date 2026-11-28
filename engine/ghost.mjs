/** 相手の山車の見え方（DESIGN.md §6.5）。外挿と、なめらかな寄せ。 */
import { step } from "./cart.mjs";
import { encodeState, decodeState } from "./cart.mjs";

export { encodeState, decodeState };

export const GHOST_MAX_AGE = 0.35; // これを超えたぶんは外挿しない（暴走を防ぐ）
export const GHOST_SMOOTH_TAU = 0.12; // 見た目を寄せる時定数
export const GHOST_LOST_S = 2.0; // これだけ届かないと「つなぎ直し中」

/** 最後に届いた状態から、ageSec 後の位置を求める。入力は届いた u, p のまま。衝突は見ない。 */
export function ghostAt(last, ageSec, course) {
  const g = { ...last };
  const age = Math.max(0, Math.min(GHOST_MAX_AGE, Number.isFinite(ageSec) ? ageSec : 0));
  const n = Math.round(age * 60);
  const inp = { u: last.u ?? 0, p: last.p ?? 0 };
  for (let i = 0; i < n; i++) step(g, course, inp, null);
  return g;
}

/** 見せる位置を、外挿した位置へ寄せる（誤差を時定数で消す）。view は { s, d, psi }。 */
export function smoothGhost(view, target, dt) {
  if (!view) return { s: target.s, d: target.d, psi: target.psi, v: target.v };
  const k = 1 - Math.exp(-dt / GHOST_SMOOTH_TAU);
  view.s += (target.s - view.s) * k;
  view.d += (target.d - view.d) * k;
  view.psi += (target.psi - view.psi) * k;
  view.v = target.v;
  return view;
}
