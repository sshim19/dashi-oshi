/** 小さな演出（砂ぼこり・星・揺れ）。prefers-reduced-motion のときは出さない。 */
export function prefersReducedMotion() {
  try {
    return !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function createFx() {
  return { dust: [], shake: 0, flash: 0 };
}

/** 画面座標 (x, y) に砂ぼこりを出す。 */
export function spawnDust(fx, x, y, n = 10, color = "rgba(240,224,190,") {
  if (prefersReducedMotion()) return;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (i % 3) * 0.7;
    const sp = 18 + ((i * 37) % 30);
    fx.dust.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: 0.55, r: 3 + (i % 3), color });
  }
}

export function kickShake(fx, amt = 1) {
  if (prefersReducedMotion()) return;
  fx.shake = Math.min(1.2, Math.max(fx.shake, amt));
}

export function stepFx(fx, dt) {
  for (const p of fx.dust) {
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
  }
  fx.dust = fx.dust.filter((p) => p.t < p.life);
  fx.shake = Math.max(0, fx.shake - dt * 3.2);
  fx.flash = Math.max(0, fx.flash - dt);
}

export function shakeOffset(fx, now) {
  if (fx.shake <= 0) return { x: 0, y: 0 };
  const a = fx.shake * 4;
  return { x: Math.sin(now * 91) * a, y: Math.cos(now * 77) * a * 0.7 };
}
