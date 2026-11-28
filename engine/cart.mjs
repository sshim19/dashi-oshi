/** 山車の動き（60Hz 固定、DESIGN.md §2.3）。通りに沿った座標 (s, d)、向き ψ（通りの向きから、右が正）。 */
import { K, DT } from "./constants.mjs";
import { kappaAt } from "./course.mjs";
import { draftFactor } from "./draft.mjs";

export function newCart(d = 0) {
  return {
    s: 0, d, psi: 0, v: 0, pb: 0,
    stun: 0, cd: 0, bcd: 0, t: 0,
    hits: 0, hitS: 0, hitW: 0, bumps: 0, lastBump: -99, scraped: 0,
    fin: null, // ゴール時刻（秒）
  };
}

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** 60Hz の 1 歩。inp = { u, p }。opp は後ろづき用の相手（{s,d,v}）か null。 */
export function step(c, course, inp, opp) {
  let u = inp.u;
  let p = inp.p;
  if (c.stun > 0) {
    c.stun -= DT;
    u = 0;
    p = 0;
  }
  c.pb += (p - c.pb) * (DT / (K.pTau + DT));
  const kap = kappaAt(course, c.s);
  const A = K.A * draftFactor(c, opp);
  c.v += (A * c.pb - K.drag * c.v) * DT;
  const ds = (c.v * Math.cos(c.psi)) / (1 - kap * c.d);
  const lim = K.omega0 * (1 - K.omegaCut * c.pb);
  const om = clamp(K.kPsi * (u * K.psiMax - c.psi) + kap * ds, -lim, lim);
  c.psi += (om - kap * ds) * DT;
  c.s += ds * DT;
  c.d += c.v * Math.sin(c.psi) * DT;
  c.t += DT;
  if (c.cd > 0) c.cd -= DT;
  if (c.bcd > 0) c.bcd -= DT;
  return c;
}

const r = Math.round;
/** 送る状態（整数）。n = ティック番号。 */
export function encodeState(c, u, p, n) {
  return { n: r(n), s: r(c.s * 100), d: r(c.d * 100), a: r(c.psi * 1000), v: r(c.v * 100), b: r(c.pb * 100), u: r(u * 100), p: r(p * 100) };
}

/** 受けた状態から、相手の山車（ゴースト）を作る。 */
export function decodeState(m) {
  const g = newCart(m.d / 100);
  g.s = m.s / 100;
  g.psi = m.a / 1000;
  g.v = m.v / 100;
  g.pb = m.b / 100;
  g.u = m.u / 100;
  g.p = m.p / 100;
  g.n = m.n;
  return g;
}
