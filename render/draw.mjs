/** 描画。canvas（844×390 論理座標）に、上から見た縦スクロールの通りを描く。エンジンの状態を読むだけ。 */
import { VIEW_W, VIEW_H, SCALE, V_MAX, HALF_W, R_STALL, R_CART, CAR_LEN, AHEAD_M, DNF_WAIT_S } from "../engine/constants.mjs";
import { makeCourse, kappaAt } from "../engine/course.mjs";
import { draftFactor } from "../engine/draft.mjs";
import { S, verdictText } from "./strings.mjs";
import { layoutFor, makeCamera } from "./view.mjs";
import { shakeOffset } from "./fx.mjs";
import { elapsed, runTime } from "../engine/race.mjs";

const TAU = Math.PI * 2;
export const COLORS = [
  { body: "#c9372c", dark: "#7d1f1a", roof: "#f0b43c", roofDark: "#b8801c", cloth: "#fff1d6", mark: "#e8473a" },
  { body: "#2a67b5", dark: "#173a6b", roof: "#f4ead2", roofDark: "#b9ab86", cloth: "#d6ecff", mark: "#3b86d8" },
];
const hash = (n) => {
  let x = Math.imul(n | 0, 0x9e3779b1) ^ 0x85ebca6b;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  return ((x ^ (x >>> 12)) >>> 0) / 4294967296;
};
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function rr(ctx, x, y, w, h, r) {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}
export { rr as roundRect };

/** s の範囲で、d1〜d2 の帯を塗る（通りの形に沿って）。 */
function band(ctx, cam, s0, s1, d1, d2, step = 1.5) {
  ctx.beginPath();
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 0; i <= n; i++) {
    const p = cam.sd(s0 + ((s1 - s0) * i) / n, d1);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  for (let i = n; i >= 0; i--) {
    const p = cam.sd(s0 + ((s1 - s0) * i) / n, d2);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function lineAlong(ctx, cam, s0, s1, d, step = 1.5) {
  ctx.beginPath();
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 0; i <= n; i++) {
    const p = cam.sd(s0 + ((s1 - s0) * i) / n, d);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
}

function glow(ctx, x, y, r, color, a = 0.5) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color.replace("A", String(a)));
  g.addColorStop(1, color.replace("A", "0"));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** 回転つきで (x, y) を中心に描く。ang は画面での時計回りのラジアン。 */
function at(ctx, x, y, ang, fn) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  fn();
  ctx.restore();
}

function drawStall(ctx, st, p, rel, seed) {
  at(ctx, p.x, p.y, rel, () => {
    const h = R_STALL * SCALE; // 半辺
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    rr(ctx, -h + 2, -h + 3, h * 2, h * 2, 3);
    ctx.fill();
    ctx.fillStyle = "#6b4a30";
    rr(ctx, -h, -h, h * 2, h * 2, 3);
    ctx.fill();
    // 縞の日よけ
    const cols = hash(seed) < 0.5 ? ["#d8453a", "#fbf0dc"] : hash(seed + 7) < 0.5 ? ["#2c6fb3", "#fbf0dc"] : ["#e19a2b", "#fbf0dc"];
    const n = 6;
    const w = (h * 2 - 2) / n;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = cols[i % 2];
      ctx.fillRect(-h + 1 + i * w, -h + 1, w + 0.5, h * 2 - 2);
    }
    ctx.strokeStyle = "rgba(60,30,20,0.55)";
    ctx.lineWidth = 1.2;
    rr(ctx, -h, -h, h * 2, h * 2, 3);
    ctx.stroke();
    // てっぺんの飾り
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, TAU);
    ctx.fill();
  });
}

function drawLantern(ctx, x, y, r, tone) {
  glow(ctx, x, y, r * 4.2, tone === 0 ? "rgba(255,170,70,A)" : "rgba(255,110,90,A)", 0.45);
  ctx.fillStyle = tone === 0 ? "#ffb347" : "#f2594a";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(255,240,200,0.85)";
  ctx.beginPath();
  ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.4, 0, TAU);
  ctx.fill();
}

/** 山車。上向きに進む。w 2.2 m × 長さ 3 m。 */
export function drawCart(ctx, x, y, ang, col, o = {}) {
  const { v = 0, now = 0, stun = false, mine = false, dim = 1 } = o;
  const wob = Math.sin(now * 13) * 0.025 * clamp(v / V_MAX, 0, 1);
  const bob = Math.sin(now * 17) * 0.6 * clamp(v / V_MAX, 0, 1);
  at(ctx, x, y + bob, ang + wob, () => {
    const W = R_CART * SCALE; // 半幅
    const Hh = (CAR_LEN * SCALE) / 2; // 半長
    ctx.globalAlpha = dim;
    ctx.fillStyle = "rgba(0,0,0,0.30)";
    rr(ctx, -W - 1, -Hh + 2, W * 2 + 4, Hh * 2, 4);
    ctx.fill();
    // 車輪
    ctx.fillStyle = "#2b1c14";
    for (const sx of [-1, 1]) for (const sy of [-0.55, 0.55]) ctx.fillRect(sx * (W + 0.5) - 2, sy * Hh - 3.2, 4, 6.4);
    // 押し棒（後ろ）
    ctx.fillStyle = "#7a5636";
    ctx.fillRect(-W * 0.75, Hh - 1, 2.4, 6);
    ctx.fillRect(W * 0.75 - 2.4, Hh - 1, 2.4, 6);
    // 本体
    ctx.fillStyle = col.body;
    rr(ctx, -W, -Hh, W * 2, Hh * 2, 3.5);
    ctx.fill();
    ctx.strokeStyle = col.dark;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // 前の幕
    ctx.fillStyle = col.cloth;
    for (let i = 0; i < 4; i++) ctx.fillRect(-W + 2 + i * ((W * 2 - 4) / 4), -Hh + 1.5, (W * 2 - 4) / 4 - 1, 4);
    // 屋根（重ねた二段）
    ctx.fillStyle = col.roofDark;
    rr(ctx, -W + 2.5, -Hh + 7, W * 2 - 5, Hh * 2 - 13, 3);
    ctx.fill();
    ctx.fillStyle = col.roof;
    rr(ctx, -W + 4, -Hh + 8.5, W * 2 - 8, Hh * 2 - 16, 2.5);
    ctx.fill();
    // 屋根の筋
    ctx.strokeStyle = "rgba(120,70,20,0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -Hh + 8.5);
    ctx.lineTo(0, Hh - 7.5);
    ctx.stroke();
    // 提灯
    ctx.fillStyle = "#fff4cf";
    ctx.beginPath();
    ctx.arc(0, -1, 3.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = col.mark;
    ctx.fillRect(-0.7, -3.6, 1.4, 5.2);
    if (mine) {
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 1.6;
      rr(ctx, -W - 1.5, -Hh - 1.5, W * 2 + 3, Hh * 2 + 3, 5);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  if (stun) {
    // ふらつく星
    for (let i = 0; i < 3; i++) {
      const a = now * 5 + (i * TAU) / 3;
      const sx = x + Math.cos(a) * 15;
      const sy = y - 16 + Math.sin(a) * 4;
      ctx.fillStyle = "#ffd95a";
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const rad = k % 2 ? 1.6 : 3.4;
        const aa = (k / 8) * TAU + now * 3;
        ctx.lineTo(sx + Math.cos(aa) * rad, sy + Math.sin(aa) * rad);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawTorii(ctx, cam, course, sCam) {
  const L = course.L;
  if (Math.abs(L - sCam) > 40) return;
  const base = cam.sd(L, 0);
  const rel = cam.th - base.th;
  at(ctx, base.x, base.y, rel, () => {
    const hw = 8.6 * SCALE;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(-hw, -3, hw * 2, 10);
    // 柱
    for (const sx of [-1, 1]) {
      ctx.fillStyle = "#b8281f";
      ctx.beginPath();
      ctx.arc(sx * 7.4 * SCALE, 0, 6, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#1f1512";
      ctx.beginPath();
      ctx.arc(sx * 7.4 * SCALE, 0, 3.4, 0, TAU);
      ctx.fill();
    }
    // 笠木（上の太い梁）と貫（下の梁）
    ctx.fillStyle = "#2a1a16";
    rr(ctx, -hw - 8, -7, hw * 2 + 16, 9, 3);
    ctx.fill();
    ctx.fillStyle = "#cc3027";
    rr(ctx, -hw - 5, -5.5, hw * 2 + 10, 5.5, 2);
    ctx.fill();
    ctx.fillStyle = "#d9392e";
    rr(ctx, -hw + 6, 2, hw * 2 - 12, 4, 1.5);
    ctx.fill();
  });
}

function drawLine(ctx, cam, s, check) {
  const a = cam.sd(s, -HALF_W);
  const b = cam.sd(s, HALF_W);
  const rel = cam.th - a.th;
  at(ctx, a.x, a.y, rel, () => {
    const w = b.x - a.x === 0 ? HALF_W * 2 * SCALE : HALF_W * 2 * SCALE;
    const cells = 16;
    const cw = w / cells;
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? "#2a1f1a" : "#f8f0e0";
        ctx.fillRect(i * cw, -6 + j * 6, cw + 0.4, 6);
      }
    }
  });
  void check;
}

/** 通りの場面（背景・通り・屋台・鳥居・山車）を、sCam を中心に描く。 */
export function drawScene(ctx, course, sCam, cx, carts, o = {}) {
  const { now = 0, view = null, fx = null, seatMe = -1 } = o;
  const cam = makeCamera(course, sCam, cx);
  const sLo = sCam - 36;
  const sHi = sCam + 50;
  // 地面
  ctx.fillStyle = "#1c1426";
  ctx.fillRect(view ? view.x0 : 0, 0, view ? view.w : VIEW_W, VIEW_H);
  // 両側: 屋根の並ぶ町並み（3 列。曲がり角の内側は、通りの曲率より奥へ行かないように止める）
  const ROWS = [
    { in: HALF_W + 1.8, w: 5, var: 5, bright: 1 },
    { in: HALF_W + 13.2, w: 6, var: 5, bright: 0.8 },
    { in: HALF_W + 25.2, w: 6, var: 5, bright: 0.6 },
  ];
  const PAL = ["#463548", "#523a3a", "#33465a", "#4a4636"];
  for (const sg of [-1, 1]) {
    const k0 = Math.floor(sLo / 9);
    const k1 = Math.ceil(sHi / 9);
    ROWS.forEach((row, ri) => {
      for (let k = k0; k <= k1; k++) {
        const hs = hash(k * 7 + ri * 3 + (sg > 0 ? 1 : 0) + 11);
        const s0 = k * 9 + 0.7;
        const s1 = k * 9 + 8.3;
        const kap = kappaAt(course, (s0 + s1) / 2);
        const dIn = row.in;
        let dOut = dIn + row.w + hs * row.var;
        if (sg * kap > 0) dOut = Math.min(dOut, 0.8 / Math.abs(kap));
        if (dOut - dIn < 1.2) continue;
        ctx.fillStyle = PAL[Math.floor(hs * 4) % 4];
        band(ctx, cam, s0, s1, sg * dIn, sg * dOut, 4);
        ctx.fill();
        ctx.globalAlpha = 1 - 0.45 * (1 - row.bright);
        ctx.fillStyle = `rgba(14,8,20,${(0.5 * (1 - row.bright)).toFixed(2)})`;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "rgba(0,0,0,0.35)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,230,200,0.12)";
        lineAlong(ctx, cam, s0 + 0.5, s1 - 0.5, sg * ((dIn + dOut) / 2), 4);
        ctx.stroke();
      }
    });
  }
  // 通り
  ctx.fillStyle = "#c8a374";
  band(ctx, cam, sLo, sHi, -HALF_W, HALF_W);
  ctx.fill();
  // 敷石の縞（速さの手がかり）
  const kb0 = Math.floor(sLo / 3);
  const kb1 = Math.ceil(sHi / 3);
  for (let k = kb0; k <= kb1; k++) {
    if (k % 2) continue;
    ctx.fillStyle = "rgba(120,80,40,0.10)";
    band(ctx, cam, k * 3, k * 3 + 3, -HALF_W, HALF_W, 3);
    ctx.fill();
  }
  // 通りのへり: 縄と杭
  for (const sg of [-1, 1]) {
    ctx.strokeStyle = "#7a4a2a";
    ctx.lineWidth = 3.5;
    lineAlong(ctx, cam, sLo, sHi, sg * (HALF_W + 0.35));
    ctx.stroke();
    ctx.strokeStyle = "#f4e6c6";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    lineAlong(ctx, cam, sLo, sHi, sg * (HALF_W + 0.35));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // 提灯
  const kl0 = Math.floor(sLo / 6);
  const kl1 = Math.ceil(sHi / 6);
  for (let k = kl0; k <= kl1; k++) {
    for (const sg of [-1, 1]) {
      const p = cam.sd(k * 6 + (sg > 0 ? 0 : 3), sg * (HALF_W + 1.1));
      drawLantern(ctx, p.x, p.y, 3.4, (k + (sg > 0 ? 1 : 0)) % 2);
    }
  }
  // 出発と鳥居の線
  if (sCam < 25) drawLine(ctx, cam, 0);
  if (Math.abs(course.L - sCam) < 35) drawLine(ctx, cam, course.L);
  // 屋台
  for (let i = 0; i < course.stalls.length; i++) {
    const st = course.stalls[i];
    if (st.s < sLo || st.s > sHi) continue;
    const p = cam.sd(st.s, st.d);
    drawStall(ctx, st, p, cam.th - p.th, i);
  }
  // 山車（遠いものから、自分を最後に）
  const order = carts.map((c, i) => ({ c, i })).sort((a, b) => (a.c.mine ? 1 : 0) - (b.c.mine ? 1 : 0));
  for (const { c } of order) {
    const p = cam.sd(c.s, c.d);
    if (p.y < -30 || p.y > VIEW_H + 30) continue;
    drawCart(ctx, p.x, p.y, cam.th - p.th + c.psi, c.col, { v: c.v, now, stun: c.stun, mine: c.mine, dim: c.dim ?? 1 });
  }
  // 鳥居（山車の上を通る高さ）
  drawTorii(ctx, cam, course, sCam);
  if (fx) {
    for (const d of fx.dust) {
      if (d.x < (view ? view.x0 : 0) || d.x > (view ? view.x0 + view.w : VIEW_W)) continue;
      const a = 0.65 * (1 - d.t / d.life);
      ctx.fillStyle = `${d.color}${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r * (1 + d.t * 1.5), 0, TAU);
      ctx.fill();
    }
  }
  void seatMe;
  return cam;
}

/* ---------- HUD ---------- */

function drawBar(ctx, view, race, seats) {
  const b = view.bar;
  ctx.fillStyle = "rgba(20,12,24,0.62)";
  rr(ctx, b.x, b.y, b.w, b.h, 10);
  ctx.fill();
  const L = race.L;
  // 曲がり角
  ctx.fillStyle = "rgba(255,240,210,0.28)";
  for (const c of race.course.corners) {
    const x0 = b.x + 12 + ((b.w - 24) * c.s0) / L;
    const x1 = b.x + 12 + ((b.w - 24) * c.s1) / L;
    rr(ctx, x0, b.y + 6, Math.max(4, x1 - x0), b.h - 12, 3);
    ctx.fill();
  }
  // 鳥居
  const gx = b.x + b.w - 12;
  ctx.fillStyle = "#d9392e";
  ctx.fillRect(gx - 5, b.y + 4, 10, 2.6);
  ctx.fillRect(gx - 4, b.y + 8, 8, 2);
  ctx.fillRect(gx - 4, b.y + 4, 2, 11);
  ctx.fillRect(gx + 2, b.y + 4, 2, 11);
  for (const s of seats) {
    const c = race.carts[s.seat];
    const f = clamp(c.s / L, 0, 1);
    const x = b.x + 12 + (b.w - 24) * f;
    ctx.fillStyle = COLORS[s.seat].body;
    ctx.strokeStyle = s.mine ? "#fff" : "rgba(255,255,255,0.7)";
    ctx.lineWidth = s.mine ? 2.2 : 1.4;
    ctx.beginPath();
    ctx.arc(x, b.y + b.h / 2, s.mine ? 6.5 : 5, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
}

function drawGap(ctx, view, me, opp) {
  const gap = opp.s - me.s;
  const y = CART_Y_OF(view);
  const py = y - gap * SCALE;
  if (py >= 44 && py <= 226) return;
  const ahead = gap > 0;
  const m = Math.max(1, Math.round(Math.abs(gap)));
  const r = ahead ? view.arrowTop : view.arrowBottom;
  const cx = view.cx;
  ctx.save();
  ctx.fillStyle = "rgba(20,12,24,0.62)";
  rr(ctx, r.x + 4, r.y, r.w - 8, r.h, 9);
  ctx.fill();
  ctx.fillStyle = ahead ? "#ffd7a0" : "#cfe0ff";
  ctx.beginPath();
  if (ahead) {
    ctx.moveTo(cx - 40, r.y + 12);
    ctx.lineTo(cx - 33, r.y + 4);
    ctx.lineTo(cx - 26, r.y + 12);
  } else {
    ctx.moveTo(cx - 40, r.y + 6);
    ctx.lineTo(cx - 33, r.y + 14);
    ctx.lineTo(cx - 26, r.y + 6);
  }
  ctx.closePath();
  ctx.fill();
  ctx.font = '700 12px "Hiragino Sans","Noto Sans JP",sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ahead ? S.gap(m) : S.gapBehind(m), cx + 8, r.y + 9.5);
  ctx.restore();
}
const CART_Y_OF = () => 206;

function drawPadGuide(ctx, view, pad, active) {
  const r = view.pad;
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, `rgba(255,248,230,${active ? 0.26 : 0.14})`);
  g.addColorStop(1, `rgba(255,248,230,${active ? 0.04 : 0.02})`);
  ctx.fillStyle = g;
  rr(ctx, r.x, r.y, r.w, r.h, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,248,230,0.28)";
  ctx.lineWidth = 1.5;
  rr(ctx, r.x, r.y, r.w, r.h, 16);
  ctx.stroke();
  // 真ん中の線（まっすぐ）
  ctx.strokeStyle = "rgba(255,248,230,0.32)";
  ctx.setLineDash([5, 6]);
  ctx.beginPath();
  ctx.moveTo(view.padX0 + 209, r.y + 8);
  ctx.lineTo(view.padX0 + 209, r.y + r.h - 8);
  ctx.stroke();
  ctx.setLineDash([]);
  // 上ほど強く押す: 小さな山形
  ctx.strokeStyle = "rgba(255,248,230,0.35)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const y = r.y + 24 + i * 22;
    const w = 10 - i * 2;
    ctx.globalAlpha = 0.9 - i * 0.25;
    ctx.beginPath();
    ctx.moveTo(r.x + 24 - w, y + 5);
    ctx.lineTo(r.x + 24, y - 3);
    ctx.lineTo(r.x + 24 + w, y + 5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (pad?.ptr) {
    ctx.fillStyle = "rgba(255,240,210,0.55)";
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pad.ptr.x, pad.ptr.y, 20, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
}

function text(ctx, str, x, y, { size = 16, color = "#fff", weight = 700, align = "center", shadow = true, base = "middle" } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  if (shadow) {
    ctx.lineWidth = Math.max(3, size / 5);
    ctx.strokeStyle = "rgba(25,12,20,0.78)";
    ctx.lineJoin = "round";
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

function parseDate(seed) {
  const m = /(\d{4})-(\d{2})-(\d{2})$/.exec(String(seed));
  return m ? { m: Number(m[2]), d: Number(m[3]) } : null;
}

function drawIntro(ctx, race, ui) {
  ctx.fillStyle = "rgba(18,10,24,0.66)";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const dt = parseDate(race.seed);
  text(ctx, dt ? S.introTitle(dt.m, dt.d) : "今日の通り", VIEW_W / 2, 130, { size: 40, color: "#ffe9b8" });
  text(ctx, S.introSub, VIEW_W / 2, 182, { size: 17, color: "#fff4dc", weight: 600 });
  let line = "";
  if (race.mode === "solo") line = S.versus(S.levelLabel[race.level]);
  else if (race.mode === "split") line = S.versusSplit;
  else line = race.runStart === null ? S.waitStart : S.versusNet;
  text(ctx, line, VIEW_W / 2, 224, { size: 17, color: "#ffd0a0", weight: 700 });
}

function drawCount(ctx, race, ui) {
  const toGo = race.runStart - race.clock;
  const n = Math.max(0, Math.ceil(toGo - 1e-9));
  const frac = n - toGo; // 0→1
  const label = S.count[n] ?? "";
  const scale = 1 + 0.35 * (1 - clamp(frac * 3, 0, 1));
  ctx.save();
  ctx.translate(VIEW_W / 2, 118);
  ctx.scale(scale, scale);
  ctx.globalAlpha = 1 - clamp((frac - 0.75) * 4, 0, 1) * 0.6;
  text(ctx, label, 0, 0, { size: 76, color: "#ffe9b8", shadow: true });
  ctx.restore();
  void ui;
}

function drawBanner(ctx, view, line1, line2, color) {
  const cx = view.mode === "split" ? view.cx : 422;
  ctx.fillStyle = "rgba(18,10,24,0.58)";
  rr(ctx, cx - 120, 76, 240, line2 ? 76 : 50, 14);
  ctx.fill();
  text(ctx, line1, cx, 98, { size: 26, color });
  if (line2) text(ctx, line2, cx, 130, { size: 22, color: "#fff4dc" });
}

function drawHintText(ctx, view, race, ui) {
  if (!ui.showHints || race.phase !== "run") return;
  const t = runTime(race);
  const idx = Math.floor(t / 3.2);
  if (idx < 0 || idx > 2) return;
  const local = t - idx * 3.2;
  const a = clamp(Math.min(local / 0.4, (3.2 - local) / 0.5), 0, 1) * 0.9;
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  text(ctx, S.hints[idx], view.cx, 74, { size: view.mode === "split" ? 13 : 16, color: "#fff4dc", weight: 700 });
  ctx.restore();
}

/** 1 つの画面（フルは 1、分割は 2）を描く。 */
function drawOneView(ctx, race, view, ui, L) {
  const seat = view.seat;
  const me = race.carts[seat];
  const opp = race.carts[1 - seat];
  const split = race.mode === "split";
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.x0 + (split ? 0 : 0), 0, view.w, VIEW_H);
  ctx.clip();
  const sh = shakeOffset(ui.fx, ui.now);
  ctx.translate(sh.x, sh.y);
  const carts = [
    { ...opp, col: COLORS[1 - seat], mine: false, stun: opp.stun > 0 && race.phase === "run", dim: 1 },
    { ...me, col: COLORS[seat], mine: true, stun: me.stun > 0 && race.phase === "run" },
  ];
  // 後ろづきの風
  const df = race.phase === "run" && me.fin === null ? draftFactor(me, opp) : 1;
  const cam = drawScene(ctx, race.course, me.s, view.cx, carts, { now: ui.now, view, fx: ui.fx[view.id] || ui.fx });
  if (df > 1.02) {
    ctx.strokeStyle = `rgba(255,255,255,${0.12 + 0.18 * (df - 1) / 1.4})`;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 5; i++) {
      const off = (((ui.now * 90 + i * 37) % 60) / 60) * 40;
      const x = view.cx + (i - 2) * 7;
      ctx.beginPath();
      ctx.moveTo(x, 190 - off);
      ctx.lineTo(x, 176 - off);
      ctx.stroke();
    }
  }
  void cam;
  ctx.restore();
  // HUD
  const vv = { ...view, mode: race.mode === "split" ? "split" : "full" };
  const seats = split ? [{ seat: seat, mine: true }, { seat: 1 - seat, mine: false }] : [{ seat: 1 - seat, mine: false }, { seat, mine: true }];
  drawBar(ctx, vv, race, seats);
  if (race.phase === "run" && me.fin === null && opp.fin === null) drawGap(ctx, vv, me, opp);
  if (race.phase === "run" || race.phase === "count") drawPadGuide(ctx, vv, race.pads[seat], race.phase === "run" && me.fin === null);
  if (race.phase === "run") drawHintText(ctx, vv, race, ui);
  // ゴールの表示
  if (me.fin !== null && race.phase !== "intro" && race.phase !== "result") {
    const win = race.result;
    drawBanner(ctx, vv, S.goal, S.timeOf(race.fin[seat]), "#ffe9b8");
    void win;
  }
  void L;
}

/** 全体を描く。race が null のときは、タイトルの背景。 */
export function drawFrame(ctx, race, ui) {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  if (!race) {
    drawBackdrop(ctx, ui);
    return;
  }
  if (race.mode === "split") {
    const L = layoutFor("split");
    L.views.forEach((v) => {
      v.seat = v.id;
    });
    for (const v of L.views) drawOneView(ctx, race, v, ui, L);
    // 仕切り
    ctx.fillStyle = "#140c18";
    ctx.fillRect(L.divider.x, 0, L.divider.w, VIEW_H);
    ctx.fillStyle = "#e8cf9a";
    ctx.fillRect(L.divider.x + 3, 0, 2, VIEW_H);
  } else {
    const L = layoutFor("full", race.lefty);
    const v = L.views[0];
    v.seat = race.seat;
    drawOneView(ctx, race, v, ui, L);
    const me = race.carts[race.seat];
    // 経過の時間
    if (race.phase === "run" && me.fin === null) text(ctx, `${elapsed(race).toFixed(1)}`, 14, 20, { size: 15, align: "left", weight: 700, color: "#fff4dc" });
    // 結果待ち
    if (me.fin !== null && race.phase === "run") {
      const w = race.mode === "net" ? (ui.reconnectingNow ? S.waitingStall : runTime(race) * 1000 > (race.fin[race.seat] || 0) + (DNF_WAIT_S - 3) * 1000 ? S.waitingSlow : S.waiting) : null;
      if (w) text(ctx, w, 422, 176, { size: 16, color: "#fff4dc" });
    }
    if (ui.reconnecting) text(ctx, S.reconnecting, 790, 58, { size: 13, align: "right", color: "#ffd0a0" });
  }
  if (race.phase === "intro") drawIntro(ctx, race, ui);
  if (race.phase === "count") drawCount(ctx, race, ui);
  void verdictText;
}

/** タイトルなどの背景: ゆっくり進む通りと、並んで走る 2 台。 */
let demoCourse = null;
function drawBackdrop(ctx, ui) {
  if (!demoCourse) demoCourse = makeCourse("dashi-oshi:title");
  const t = ui.now || 0;
  const s = 30 + ((t * 5) % 120);
  const view = { x0: 0, w: VIEW_W };
  drawScene(
    ctx,
    demoCourse,
    s,
    422,
    [
      { s: s + 6 + Math.sin(t * 0.7) * 1.5, d: -2.6 + Math.sin(t * 0.5), psi: Math.sin(t * 0.5) * 0.1, v: 8, col: COLORS[0], mine: false },
      { s: s + 2 + Math.cos(t * 0.6) * 1.5, d: 2.6 + Math.cos(t * 0.45), psi: Math.cos(t * 0.45) * 0.1, v: 8, col: COLORS[1], mine: false },
    ],
    { now: t, view },
  );
}
export { AHEAD_M };
