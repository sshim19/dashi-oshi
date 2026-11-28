/** 画面の配置（DESIGN.md §5.1, §5.2）とカメラ。純関数だけ。tests/layout.test.mjs が矩形を検査する。 */
import { VIEW_W, VIEW_H, SCALE, CART_Y, RIGHT_X0, HALF_W_VIEW } from "../engine/constants.mjs";
import { padRect } from "../engine/pad.mjs";
import { worldAt } from "../engine/course.mjs";

const r = (x, y, w, h, extra = {}) => ({ x, y, w, h, ...extra });

/** mode: "full" | "split"。lefty: 左手で押す（フルのパッドを左半分へ）。 */
export function layoutFor(mode, lefty = false) {
  if (mode === "split") {
    const mute = r(400, 0, 44, 44, { name: "mute", button: true, hud: true });
    const views = [0, RIGHT_X0].map((x0, i) => ({
      id: i,
      x0,
      padX0: x0,
      w: HALF_W_VIEW,
      cx: x0 + 209,
      hud: r(x0, 0, HALF_W_VIEW, 40),
      bar: r(i === 0 ? x0 + 8 : x0 + 30, 10, 386, 20),
      pad: r(...Object.values(padRect(x0))),
      cart: r(x0 + 209 - 8, CART_Y - 12, 16, 24),
      arrowTop: r(x0 + 209 - 56, 44, 112, 18),
      arrowBottom: r(x0 + 209 - 56, 226, 112, 18),
      road: r(x0 + 209 - 56, 40, 112, 190),
    }));
    return { mode, mute, views, divider: r(HALF_W_VIEW, 0, RIGHT_X0 - HALF_W_VIEW, VIEW_H), hint: null };
  }
  const x0 = lefty ? 0 : RIGHT_X0;
  const mute = r(792, 0, 44, 44, { name: "mute", button: true, hud: true });
  const view = {
    id: 0,
    x0: 0,
    padX0: x0,
    w: VIEW_W,
    cx: 422,
    hud: r(0, 0, VIEW_W, 40),
    bar: r(120, 10, 604, 20),
    pad: r(...Object.values(padRect(x0))),
    cart: r(422 - 8, CART_Y - 12, 16, 24),
    arrowTop: r(366, 44, 112, 18),
    arrowBottom: r(366, 226, 112, 18),
    road: r(366, 40, 112, 190),
  };
  return { mode, mute, views: [view], divider: null, hint: r(124, 352, 596, 38) };
}

/** 要素の一覧（U1 の検査用）。name、矩形、button / hud の印。 */
export function elementsOf(L) {
  const out = [L.mute];
  for (const v of L.views) {
    out.push({ ...v.hud, name: `hud${v.id}`, hud: true });
    out.push({ ...v.bar, name: `bar${v.id}`, hud: true });
    out.push({ ...v.pad, name: `pad${v.id}` });
    out.push({ ...v.cart, name: `cart${v.id}` });
  }
  return out;
}

/**
 * カメラ: 自分の山車の s の、通りの中心線を基準に、通りの向きが画面の上になるよう回す。
 * 世界の点 (s, d) → 画面の (x, y)。縮尺は 7 wu / m。
 */
export function makeCamera(course, sCam, cx, cy = CART_Y) {
  const w0 = worldAt(course, sCam, 0);
  const tx = Math.cos(w0.th);
  const ty = Math.sin(w0.th);
  const nx = Math.sin(w0.th);
  const ny = -Math.cos(w0.th);
  return {
    th: w0.th,
    cx,
    cy,
    /** 世界座標 (x, y) → 画面 */
    toScreen(wx, wy) {
      const dx = wx - w0.x;
      const dy = wy - w0.y;
      return { x: cx + SCALE * (dx * nx + dy * ny), y: cy - SCALE * (dx * tx + dy * ty) };
    },
    /** (s, d) → 画面 */
    sd(s, d) {
      const w = worldAt(course, s, d);
      const dx = w.x - w0.x;
      const dy = w.y - w0.y;
      return { x: cx + SCALE * (dx * nx + dy * ny), y: cy - SCALE * (dx * tx + dy * ty), th: w.th };
    },
  };
}
export { VIEW_W, VIEW_H };
