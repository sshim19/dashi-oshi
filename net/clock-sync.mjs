// 時計あわせ（DESIGN §6.4）。cs / cr の往復から、host 時計 − guest 時計 の推定 θ を決める純関数。
//
//   guest が cs を送った時刻 t0（guest 時計）、host が受けた時刻 t1（host 時計）、guest が cr を受けた時刻 t3（guest 時計）。
//   RTT = t3 − t0、θ = ((t1 − t0) + (t1 − t3)) / 2。RTT が最小の標本を採る
//   （往きと帰りの遅延の差だけが誤差として残る）。

export const SYNC_SAMPLES = 8;        // 往復の回数
export const SYNC_INTERVAL_MS = 120;  // cs の間隔

export function sampleFrom({ t0, t1, t3 }) {
  return { rtt: t3 - t0, theta: ((t1 - t0) + (t1 - t3)) / 2 };
}

/** samples: [{ rtt, theta }, ...] → 一番 RTT が小さい標本（同じなら先のもの）。なければ null。 */
export function pickBest(samples) {
  let best = null;
  for (const s of samples) {
    if (!s || !Number.isFinite(s.rtt) || !Number.isFinite(s.theta) || s.rtt < 0) continue;
    if (best === null || s.rtt < best.rtt) best = s;
  }
  return best ? { rtt: best.rtt, theta: best.theta } : null;
}

/** host 時計の時刻 → guest 時計の時刻。 */
export const hostToGuest = (atHostMs, theta) => atHostMs - theta;

export function createClockSync() {
  const samples = [];
  return {
    add(t0, t1, t3) {
      const s = sampleFrom({ t0, t1, t3 });
      if (!Number.isFinite(s.rtt) || !Number.isFinite(s.theta) || s.rtt < 0) return null;
      samples.push(s);
      return s;
    },
    best: () => pickBest(samples),
    reset() { samples.length = 0; },
    get count() { return samples.length; },
  };
}
