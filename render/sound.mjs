/** Web Audio の合成音。祭りの太鼓と木の音。素材ファイルなし。 */
let ctx = null;
let master = null;
let muted = false;

function ensure() {
  if (muted) return null;
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    } catch {
      ctx = null;
      return null;
    }
  }
  if (ctx.state === "suspended") ctx.resume?.().catch(() => {});
  return ctx;
}

export function unlock() {
  ensure();
}

export function setMuted(v) {
  muted = !!v;
}

function tone({ f = 440, type = "sine", dur = 0.12, gain = 0.2, attack = 0.004, slide = 0, delay = 0 }) {
  const c = ensure();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise({ dur = 0.15, gain = 0.1, freq = 1200, delay = 0, q = 0.8 }) {
  const c = ensure();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = c.createBufferSource();
  s.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.value = gain;
  s.connect(f);
  f.connect(g);
  g.connect(master);
  s.start(t0);
}

export const sfx = {
  /** 太鼓 1 打。f は低いほど大きな太鼓。 */
  drum: (f = 110, gain = 0.32) => {
    tone({ f, type: "sine", dur: 0.22, gain, slide: -f * 0.45 });
    noise({ dur: 0.05, gain: gain * 0.25, freq: 600 });
  },
  /** 走りの拍。速いほど高く軽い。 */
  beat: (speed01 = 0.5) => tone({ f: 90 + 40 * speed01, type: "sine", dur: 0.12, gain: 0.16 + 0.06 * speed01, slide: -30 }),
  count: (n) => {
    if (n === 0) {
      tone({ f: 90, type: "sine", dur: 0.5, gain: 0.45, slide: -35 });
      noise({ dur: 0.12, gain: 0.12, freq: 500 });
      tone({ f: 180, type: "triangle", dur: 0.3, gain: 0.12, delay: 0.02 });
    } else tone({ f: 120, type: "sine", dur: 0.18, gain: 0.3, slide: -40 });
  },
  stall: () => {
    noise({ dur: 0.22, gain: 0.2, freq: 700, q: 1.2 });
    tone({ f: 150, type: "square", dur: 0.12, gain: 0.08, slide: -70 });
  },
  wall: () => {
    noise({ dur: 0.16, gain: 0.16, freq: 420, q: 0.9 });
    tone({ f: 100, type: "sine", dur: 0.14, gain: 0.2, slide: -40 });
  },
  bump: () => {
    tone({ f: 130, type: "sine", dur: 0.16, gain: 0.3, slide: -50 });
    noise({ dur: 0.07, gain: 0.1, freq: 900 });
  },
  goal: () => {
    [0, 0.13, 0.26].forEach((d) => tone({ f: 100, type: "sine", dur: 0.3, gain: 0.35, slide: -30, delay: d }));
    tone({ f: 523, type: "triangle", dur: 0.5, gain: 0.08, delay: 0.4 });
  },
  start: () => tone({ f: 330, type: "sine", dur: 0.12, gain: 0.08 }),
  win: () => {
    [523, 659, 784].forEach((f, i) => tone({ f, type: "triangle", dur: 0.45, gain: 0.1, delay: i * 0.13 }));
  },
  lose: () => {
    [330, 262].forEach((f, i) => tone({ f, type: "sine", dur: 0.4, gain: 0.08, delay: i * 0.16 }));
  },
};
