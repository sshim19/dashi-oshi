/** 指の動きの小さなアニメ（遊び方）。左に通りと山車、右にパッドと指。 */
import { prefersReducedMotion } from "./fx.mjs";
import { roundRect, COLORS, drawCart } from "./draw.mjs";

const ease = (u) => u * u * (3 - 2 * u);
const TAU = Math.PI * 2;

function finger(ctx, x, y, press) {
  ctx.save();
  ctx.fillStyle = `rgba(255,226,196,${0.78 + 0.2 * press})`;
  ctx.strokeStyle = "rgba(120,80,50,0.75)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 11 * (0.88 + 0.12 * press), 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** i = 0 押したまま / 1 左右に寄せる / 2 上げ下げ */
export function drawGuideScene(ctx, i, now) {
  const W = 220;
  const H = 124;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#2a1f30";
  ctx.fillRect(0, 0, W, H);
  // 通り
  ctx.fillStyle = "#c8a374";
  ctx.fillRect(14, 0, 70, H);
  ctx.fillStyle = "rgba(120,80,40,0.12)";
  const sc = prefersReducedMotion() ? 0 : (now * 40) % 28;
  for (let y = -28 + sc; y < H; y += 28) ctx.fillRect(14, y, 70, 14);
  ctx.fillStyle = "#7a4a2a";
  ctx.fillRect(12, 0, 3, H);
  ctx.fillRect(83, 0, 3, H);
  // パッド
  ctx.fillStyle = "rgba(255,248,230,0.16)";
  roundRect(ctx, 106, 10, 104, 104, 12);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,248,230,0.4)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.setLineDash([4, 5]);
  ctx.beginPath();
  ctx.moveTo(158, 16);
  ctx.lineTo(158, 108);
  ctx.stroke();
  ctx.setLineDash([]);
  const T = prefersReducedMotion() ? 0.5 : (now % 3.2) / 3.2;
  let fx = 158;
  let fy = 86;
  let press = 1;
  let cartX = 49;
  let cartAng = 0;
  let cartY = 80;
  if (i === 0) {
    const u = T < 0.15 ? ease(T / 0.15) : T > 0.8 ? 1 - ease((T - 0.8) / 0.2) : 1;
    press = u;
    fy = 100 - 14 * u;
    cartY = 84 - 12 * Math.min(1, T * 1.5);
  } else if (i === 1) {
    const k = Math.sin(T * TAU);
    fx = 158 + k * 34;
    fy = 80;
    cartX = 49 + k * 14;
    cartAng = k * 0.35;
  } else {
    const k = 0.5 - 0.5 * Math.cos(T * TAU);
    fy = 100 - 62 * k;
    fx = 158;
    cartY = 84 - 8 * k;
    // 上へずらすと速い線
    ctx.strokeStyle = `rgba(255,255,255,${0.15 + 0.5 * k})`;
    ctx.lineWidth = 1.5;
    for (let j = 0; j < 4; j++) {
      const y = 20 + ((now * 120 + j * 30) % 80);
      ctx.beginPath();
      ctx.moveTo(30 + j * 14, y);
      ctx.lineTo(30 + j * 14, y + 8 + 14 * k);
      ctx.stroke();
    }
  }
  drawCart(ctx, cartX, cartY, cartAng, COLORS[0], { now, v: i === 2 ? 8 : 5 });
  finger(ctx, fx, fy, press);
}
