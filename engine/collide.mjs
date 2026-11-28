/** 屋台と壁のぶつかり（DESIGN.md §2.4）。山車どうしは contact.mjs。 */
import { K, R_CART, R_STALL, WALL_LIM, DT } from "./constants.mjs";
import { kappaAt } from "./course.mjs";

export const HIT_STALL = 1;
export const HIT_WALL = 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** 位置の調整のあと、ぶつかりを処理する。戻り値は、数えた種類のビット（HIT_STALL | HIT_WALL）。 */
export function hitWorld(c, course) {
  let out = 0;
  // 壁
  if (Math.abs(c.d) >= WALL_LIM - 0.05 && c.cd <= 0) {
    c.v *= 1 - K.wallScrape * DT; // こすりつくと速さを失う（壁沿いに走り続けると止まる）
    c.scraped += DT;
  }
  if (Math.abs(c.d) > WALL_LIM) {
    c.d = Math.sign(c.d) * WALL_LIM;
    if (c.cd <= 0) {
      c.psi *= -0.3;
      c.v *= K.wallV;
      c.stun = K.wallStun;
      c.hits++;
      c.hitW++;
      out |= HIT_WALL;
    }
    c.cd = K.hitCd;
  }
  // 屋台
  const stalls = course.stalls;
  for (let i = 0; i < stalls.length; i++) {
    const st = stalls[i];
    if (st.s < c.s - 6) continue;
    if (st.s > c.s + 6) break;
    const sc = 1 - kappaAt(course, c.s) * c.d;
    const dx = (c.s - st.s) * sc;
    const dy = c.d - st.d;
    const r = R_CART + R_STALL;
    const dd = Math.hypot(dx, dy);
    if (dd < r) {
      const nx = dd > 1e-6 ? dx / dd : -1;
      const ny = dd > 1e-6 ? dy / dd : 0;
      const alongside = Math.abs(ny) >= (K.alongside ?? 0.9);
      // 屋台のほぼ真横でぶつかったときは、横へ押し出して、前へ進んでも当たり直さない位置にする
      // （すぐ横で何度も当たり直して動けなくなるのを防ぐ）
      const sgn = ny >= 0 ? 1 : -1;
      const d1 = alongside ? st.d + sgn * r : c.d + ny * (r - dd);
      if (nx < 0 && Math.abs(d1) > WALL_LIM + 1e-6) {
        // 屋台と壁のあいだのすき間に押し込まれるときは、屋台の真後ろへ戻す（挟まって動けなくなるのを防ぐ）
        c.s = st.s - r / sc;
        c.d = clamp(st.d, -WALL_LIM, WALL_LIM);
      } else {
        if (!alongside) c.s += (nx * (r - dd)) / sc;
        c.d = d1;
      }
      if (c.cd <= 0) {
        c.v *= K.stallV;
        c.stun = K.stallStun;
        c.psi = clamp(c.psi + clamp(ny * 0.3, -0.3, 0.3), -1, 1);
        c.hits++;
        c.hitS++;
        out |= HIT_STALL;
      }
      c.cd = K.hitCd;
    }
  }
  return out;
}
