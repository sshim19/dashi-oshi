/** コースの生成（日ごとに全員同じ）。DESIGN.md §2.7。決定的: 同じ文字列なら同じコース。 */
import { hashSeed, rngStep } from "./rng.mjs";
import { K } from "./constants.mjs";

export function makeCourse(seedStr) {
  let a = hashSeed(seedStr);
  const R = (lo, hi) => {
    const s = rngStep(a);
    a = s.a;
    return lo + (hi - lo) * s.value;
  };
  // 直線と曲がり角の長さを先に引く。全長が 641〜699 m からはみ出たら、直線だけを比例で伸び縮みさせて収める
  const sign0 = R(0, 1) < 0.5 ? -1 : 1;
  const plan = [];
  const straight = (lo, hi) => plan.push({ k: 0, len: R(lo, hi) * K.scaleL });
  const corner = (sign) => {
    const r = R(13, 18);
    const ang = R(1.3, 1.7);
    plan.push({ k: sign / r, len: r * ang });
  };
  straight(148.5, 164.5);
  corner(sign0);
  straight(138.5, 153.5);
  corner(-sign0 * (R(0, 1) < 0.75 ? 1 : -1));
  straight(132.5, 147.5);
  corner(R(0, 1) < 0.5 ? -1 : 1);
  straight(105.5, 120.5);
  const sumS = plan.reduce((a, g) => a + (g.k === 0 ? g.len : 0), 0);
  const sumC = plan.reduce((a, g) => a + (g.k !== 0 ? g.len : 0), 0);
  const tot = sumS + sumC;
  const want = tot < 641 ? 641 : tot > 699 ? 699 : tot;
  const f = (want - sumC) / sumS;
  const segs = [];
  let s = 0;
  for (const g of plan) {
    const len = g.k === 0 ? g.len * f : g.len;
    segs.push({ s0: s, len, k: g.k });
    s += len;
  }
  const L = s;
  // 屋台の群れ（直線のみ）。各群れ 3〜4 軒、間隔 10〜13 m、左右は交互（25% で反転）
  const stalls = [];
  const cl = []; // 群れ: { at（stalls の最後の添字）, gap, side, end }
  for (const sg of segs) {
    if (sg.k !== 0) continue;
    let cs = sg.s0 + (sg.s0 === 0 ? 70 : 36);
    const end = sg.s0 + sg.len - 24;
    while (cs < end - 34 && cl.length < 7) {
      let n = Math.floor(R(3.4, 5));
      const gap = R(10, 13);
      if (stalls.length + n > 27) n = 27 - stalls.length;
      if (n < 3 || cs + (n - 1) * gap > end) break; // 曲がり角の手前 24 m は屋台なし
      let side = R(0, 1) < 0.5 ? -1 : 1;
      for (let i = 0; i < n; i++) {
        stalls.push({ s: cs + i * gap, d: side * R(0.6, 5.8) });
        side = -side;
        if (R(0, 1) < 0.25) side = -side;
      }
      cl.push({ at: stalls.length - 1, gap, side, end });
      cs += (n - 1) * gap + R(14, 22);
    }
  }
  // 屋台が少なすぎるときは、入る群れの最後に 1 軒足す（次の群れとの間が 14 m 以上空くときだけ）
  for (let pass = 0; pass < 8 && stalls.length < 15; pass++) {
    for (let j = 0; j < cl.length && stalls.length < 15; j++) {
      const c = cl[j];
      if (c.added) continue;
      const last = stalls[c.at];
      const sNew = last.s + c.gap;
      const next = stalls[c.at + 1];
      if (sNew > c.end || (next && next.s - sNew < 14)) continue;
      stalls.splice(c.at + 1, 0, { s: sNew, d: c.side * R(0.6, 5.8) });
      c.added = true;
      for (let q = j + 1; q < cl.length; q++) cl[q].at++;
    }
  }
  // 通りの中心線の位置と向き（描画用）。向きは進むほど、κ>0 で右へ曲がる（θ が減る）
  let x = 0;
  let y = 0;
  let th = Math.PI / 2;
  for (const sg of segs) {
    sg.x0 = x;
    sg.y0 = y;
    sg.th0 = th;
    const dth = -sg.k * sg.len;
    if (sg.k === 0) {
      x += sg.len * Math.cos(th);
      y += sg.len * Math.sin(th);
    } else {
      // 円弧: C(s) = C0 + (1/k)·(…) を θ の変化から
      x += (Math.sin(th + dth) - Math.sin(th)) / -sg.k;
      y += (-Math.cos(th + dth) + Math.cos(th)) / -sg.k;
      th += dth;
    }
  }
  const corners = segs.filter((g) => g.k !== 0).map((g) => ({ s0: g.s0, s1: g.s0 + g.len, k: g.k }));
  return { seed: seedStr, L, segs, stalls, corners, clusters: cl.length };
}

export function courseLength(course) {
  return course.L;
}

/** 距離 s のところの曲率（0 = 直線）。 */
export function kappaAt(course, s) {
  const segs = course.segs;
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    if (s < g.s0 + g.len) return g.k;
  }
  return 0;
}

/** 中心線の位置と向き。範囲の外は、始めと終わりの直線を延ばす。 */
export function frameAt(course, s) {
  const segs = course.segs;
  let g = segs[0];
  if (s >= 0) {
    g = segs[segs.length - 1];
    for (let i = 0; i < segs.length; i++) {
      if (s < segs[i].s0 + segs[i].len) {
        g = segs[i];
        break;
      }
    }
  }
  const ds = s - g.s0;
  if (g.k === 0) return { x: g.x0 + ds * Math.cos(g.th0), y: g.y0 + ds * Math.sin(g.th0), th: g.th0 };
  const th = g.th0 - g.k * ds;
  return { x: g.x0 + (Math.sin(th) - Math.sin(g.th0)) / -g.k, y: g.y0 + (-Math.cos(th) + Math.cos(g.th0)) / -g.k, th };
}

/** (s, d) の世界の座標。d は右が正（右の法線は (sinθ, −cosθ)）。 */
export function worldAt(course, s, d) {
  const f = frameAt(course, s);
  return { x: f.x + d * Math.sin(f.th), y: f.y - d * Math.cos(f.th), th: f.th };
}
