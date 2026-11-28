// 勝ち負けの式（DESIGN §6.7）。両端末が同じ2つの数 (tHost, tGuest) からこの関数で決める。
// エンジン側（レースの終わりの判定）もこれを import する。
//
// tHost / tGuest: 走り開始からのゴール時刻（ミリ秒の整数）。ゴールできなかったときは null。

export const TIE_MS = 40;          // これ未満の差は引き分け（写真判定）
export const DNF_WAIT_MS = 15000;  // 相手のゴールから数えて、ゴールできなかったと決めるまで（§2.1、8秒から延長）
export const CAP_MS = 100000;      // 走りの上限

const norm = (t) => (typeof t === "number" && Number.isFinite(t) ? t : null);

/** → "host" | "guest" | "draw"。引数を入れ替えると結果も入れ替わる（対称）。 */
export function adjudicate(tHostMs, tGuestMs) {
  const h = norm(tHostMs), g = norm(tGuestMs);
  if (h === null && g === null) return "draw";
  if (h === null) return "guest";
  if (g === null) return "host";
  if (Math.abs(h - g) < TIE_MS) return "draw";
  return h < g ? "host" : "guest";
}

/** 結果の指紋: "<hostの t>|<guestの t>"（null は n）。done で交換して一致を確かめる。 */
export function digestOf(tHostMs, tGuestMs) {
  const f = (t) => (norm(t) === null ? "n" : String(Math.round(t)));
  return `${f(tHostMs)}|${f(tGuestMs)}`;
}
