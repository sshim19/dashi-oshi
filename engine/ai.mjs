/** 押し手（AI）。先読み型（DESIGN.md §8, §11）。人間と同じ限りで動く:
 *  見えるのは画面に映る範囲の屋台と、自分と相手の位置・速さだけ（相手の入力は見ない）。
 *  出力は仮想の指（半径 rF の散り、最高速度 vF、反応の遅れ）を padInput に通した { u, p }。 */
import { K, DT, WALL_LIM, R_CART, R_STALL } from "./constants.mjs";
import { step } from "./cart.mjs";
import { kappaAt } from "./course.mjs";
import { padInput, ptrFor } from "./pad.mjs";
import { rngStep, rngGauss } from "./rng.mjs";

/** §11 の正直なボット（tests/bots.mjs）が使う数字。動かさない。 */
export const LEVELS = {
  novice: { tauR: 0.34, horizon: 1.1, every: 0.3, sd: 0.5, vF: 400, rF: 22, w: { stall: 30, wall: 20, opp: 4 }, pTop: 1.0 },
  mid: { tauR: 0.22, horizon: 1.3, every: 0.22, sd: 0.3, vF: 600, rF: 22, w: { stall: 60, wall: 40, opp: 8 }, pTop: 1.0 },
  skilled: { tauR: 0.17, horizon: 1.5, every: 0.2, sd: 0.2, vF: 850, rF: 22, w: { stall: 60, wall: 40, opp: 8 }, pTop: 1.0 },
};

/** ひとり用の押し手（ゲーム側）。フェーズ4で一人前・名人を弱めた。LEVELS は変えていない。 */
export const PUSHER_LEVELS = {
  novice: { tauR: 0.34, horizon: 1.1, every: 0.3, sd: 0.5, vF: 400, rF: 22, w: { stall: 30, wall: 20, opp: 4 }, pTop: 1.0, miss: 0 },
  mid: { tauR: 0.22, horizon: 1.3, every: 0.22, sd: 0.3, vF: 600, rF: 22, w: { stall: 60, wall: 40, opp: 8 }, pTop: 1.0, miss: 0.04 },
  skilled: { tauR: 0.17, horizon: 1.5, every: 0.2, sd: 0.2, vF: 850, rF: 22, w: { stall: 60, wall: 40, opp: 8 }, pTop: 1.0, miss: 0.04 },
};
const US = [-0.9, -0.55, -0.25, 0, 0.25, 0.55, 0.9];
const PS = [0.35, 0.55, 0.7, 0.85, 1.0];
export const SEE_AHEAD = 23; // 画面に映る範囲（m）
export const SEE_BEHIND = 26;

function blank() {
  return { s: 0, d: 0, psi: 0, v: 0, pb: 0, stun: 0, cd: 0, bcd: 0, t: 0 };
}
function load(dst, src) {
  dst.s = src.s;
  dst.d = src.d;
  dst.psi = src.psi;
  dst.v = src.v;
  dst.pb = src.pb;
  dst.stun = 0;
  dst.cd = 0;
  dst.bcd = 0;
  dst.t = 0;
}

/**
 * @param {object} o
 * @param {"novice"|"mid"|"skilled"} o.level
 * @param {number} o.seed 乱数の種（コースの生成には触れない別ストリーム）
 * @param {object} [o.over] 指の半径などの上書き（テスト用。出荷の押し手は上書きしない）
 * @param {(c:object, op:object|null, i:number)=>number} [o.costHook] テスト用の追加コスト
 * @param {boolean} [o.avoidOpp=true] 相手を避ける（ぶつけ屋は false）
 * @param {"bot"|"pusher"} [o.profile="bot"] pusher はひとり用の押し手（PUSHER_LEVELS）
 */
export function createPusher({ level, seed, over = {}, costHook = null, avoidOpp = true, profile = "bot" }) {
  const base = (profile === "pusher" ? PUSHER_LEVELS : LEVELS)[level];
  const L = { ...base, ...over };
  let a = (seed >>> 0) || 1;
  const g = () => {
    const r = rngGauss(a);
    a = r.a;
    return r.value;
  };
  const uni = () => {
    const r = rngStep(a);
    a = r.a;
    return r.value;
  };
  const b = {
    level,
    L,
    finger: ptrFor(0, 0.3),
    off: { x: 0, y: 0 },
    offT: { x: 0, y: 0 },
    tOff: 0,
    tD: 0,
    cmd: { u: 0, p: 0.4 },
    missMul: 1,
    missT: 0,
    hist: [],
  };
  const me = blank();
  const cand = blank();
  const ghost = { s: 0, d: 0, v: 0 };
  const lag = Math.round(L.tauR / DT);
  const nOuter = Math.round(L.horizon / 0.05);

  function plan(course, o, op) {
    load(me, o);
    me.d = o.d + g() * L.sd;
    // 反応のぶんは、前の指令を続けたと仮定して進める
    for (let i = 0; i < lag; i++) step(me, course, b.cmd, null);
    const seen = op ? { s: op.s + g() * 0.5, d: op.d + g() * L.sd, v: op.v } : null;
    // 見える範囲の屋台だけ
    const lo = me.s - 6;
    const hi = me.s + SEE_AHEAD + 6;
    const local = [];
    for (const st of course.stalls) {
      if (st.s < lo) continue;
      if (st.s > hi) break;
      local.push(st);
    }
    let best = null;
    let bc = 1e18;
    const rr = R_CART + R_STALL + 0.35;
    for (const u of US) {
      for (const p of PS) {
        if (p > L.pTop + 1e-9) continue;
        load(cand, me);
        let cost = 0;
        const inp = { u, p };
        for (let i = 0; i < nOuter; i++) {
          if (seen) {
            ghost.s = seen.s + seen.v * 0.05 * i;
            ghost.d = seen.d;
            ghost.v = seen.v;
          }
          for (let k = 0; k < 3; k++) {
            if (seen) ghost.s += ghost.v * DT;
            step(cand, course, inp, seen ? ghost : null);
          }
          const sc = 1 - kappaAt(course, cand.s) * cand.d;
          if (Math.abs(cand.d) > WALL_LIM) cost += L.w.wall;
          for (let j = 0; j < local.length; j++) {
            const st = local[j];
            if (st.s < cand.s - 5) continue;
            if (st.s > cand.s + 5) break;
            if (Math.hypot((cand.s - st.s) * sc, cand.d - st.d) < rr) cost += L.w.stall;
          }
          if (seen && avoidOpp) {
            const os = seen.s + seen.v * 0.05 * (i + 1);
            if (Math.hypot(cand.s - os, cand.d - seen.d) < 2 * R_CART + 0.4) cost += L.w.opp;
          }
          if (costHook) cost += costHook(cand, seen, i);
        }
        cost -= cand.s - me.s - 0.3 * Math.abs(u - b.cmd.u) - 0.4 * Math.abs(cand.psi);
        if (cost < bc) {
          bc = cost;
          best = { u, p };
        }
      }
    }
    return best;
  }

  /** 1 ティック。cart は自分の山車、opp は相手の山車（見える範囲だけ使う）。戻り値は padInput を通した { u, p }。 */
  b.tick = function tick(cart, course, opp) {
    b.hist.push({ s: cart.s, d: cart.d, psi: cart.psi, v: cart.v, pb: cart.pb });
    if (b.hist.length > 40) b.hist.shift();
    b.tD -= DT;
    if (b.tD <= 0) {
      b.tD = L.every;
      const o = b.hist[b.hist.length - 1 - Math.min(b.hist.length - 1, lag)];
      let op = null;
      if (opp) {
        const gap = opp.s - cart.s;
        if (gap <= SEE_AHEAD && gap >= -SEE_BEHIND) op = opp;
      }
      b.cmd = plan(course, o, op);
      if ((L.miss || 0) > 0 && uni() < L.miss) {
        b.missMul = uni() < 0.5 ? 0.65 : 1.35;
        b.missT = 0.5 + 0.4 * uni();
      }
    }
    if (b.missT > 0) b.missT -= DT;
    b.tOff -= DT;
    if (b.tOff <= 0) {
      b.tOff = 0.35;
      const th = uni() * 6.283;
      const rr = L.rF * Math.sqrt(uni());
      b.offT = { x: rr * Math.cos(th), y: rr * Math.sin(th) };
    }
    const k = DT / (0.15 + DT);
    b.off.x += (b.offT.x - b.off.x) * k;
    b.off.y += (b.offT.y - b.off.y) * k;
    const pOut = b.missT > 0 ? Math.max(0, Math.min(1, b.cmd.p * b.missMul)) : b.cmd.p;
    const tg = ptrFor(b.cmd.u, pOut);
    tg.x += b.off.x;
    tg.y += b.off.y;
    const dx = tg.x - b.finger.x;
    const dy = tg.y - b.finger.y;
    const dist = Math.hypot(dx, dy) + 1e-9;
    const f = Math.min(1, (L.vF * DT) / dist);
    b.finger.x += dx * f;
    b.finger.y += dy * f;
    return padInput(b.finger);
  };
  return b;
}
