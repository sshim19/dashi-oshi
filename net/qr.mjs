// 小さな QR エンコーダ（外部ライブラリなし）。バイトモード、誤り訂正 M、バージョン 1–10（自動選択）。
// 出力は行列（true=黒）と SVG パス。URL（約46文字）はバージョン4（33×33）になる。

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();
const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]);

function rsGenerator(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const rem = new Array(ecLen).fill(0);
  for (const b of data) {
    const factor = b ^ rem.shift();
    rem.push(0);
    if (factor !== 0) for (let i = 0; i < ecLen; i++) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
}

// 誤り訂正 M の表: [ブロックあたりの訂正語数, [[ブロック数, データ語数], ...]]
const EC_M = {
  1: [10, [[1, 16]]],
  2: [16, [[1, 28]]],
  3: [26, [[1, 44]]],
  4: [18, [[2, 32]]],
  5: [24, [[2, 43]]],
  6: [16, [[4, 27]]],
  7: [18, [[4, 31]]],
  8: [22, [[2, 38], [2, 39]]],
  9: [22, [[3, 36], [2, 37]]],
  10: [26, [[4, 43], [1, 44]]],
};
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };

function dataCapacity(v) {
  const [, groups] = EC_M[v];
  return groups.reduce((s, [n, d]) => s + n * d, 0);
}

export function utf8(text) {
  return Array.from(new TextEncoder().encode(text));
}

function pickVersion(len) {
  for (let v = 1; v <= 10; v++) {
    const countBits = v < 10 ? 8 : 16;
    if (4 + countBits + len * 8 <= dataCapacity(v) * 8) return v;
  }
  throw new Error("QR: データが長すぎます（バージョン10まで）");
}

function buildCodewords(bytes, v) {
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capBits = dataCapacity(v) * 8;
  put(0, Math.min(4, capBits - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    data.push(b);
  }
  for (let pad = 0xec; data.length < dataCapacity(v); pad ^= 0xec ^ 0x11) data.push(pad);

  const [ecLen, groups] = EC_M[v];
  const blocks = [];
  let off = 0;
  for (const [n, d] of groups) {
    for (let i = 0; i < n; i++) { blocks.push(data.slice(off, off + d)); off += d; }
  }
  const ecs = blocks.map((b) => rsRemainder(b, ecLen));
  const out = [];
  const maxD = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

function bchFormat(data5) {
  let rem = data5;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data5 << 10) | rem) ^ 0x5412;
}
function bchVersion(v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (v << 12) | rem;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function penalty(m, n) {
  let p = 0;
  // N1: 同色が5つ以上続く
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      let run = 1;
      for (let j = 1; j < n; j++) {
        const a = pass ? m[j][i] : m[i][j];
        const b = pass ? m[j - 1][i] : m[i][j - 1];
        if (a === b) run++;
        else { if (run >= 5) p += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) p += 3 + (run - 5);
    }
  }
  // N2: 2×2 の同色
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const v = m[r][c];
    if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) p += 3;
  }
  // N3: 1:1:3:1:1 の並び（前後どちらかに白4つ）
  const pat = [1, 0, 1, 1, 1, 0, 1];
  const at = (pass, i, j) => (pass ? m[j][i] : m[i][j]);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) for (let j = 0; j + 7 <= n; j++) {
    let ok = true;
    for (let k = 0; k < 7; k++) if ((at(pass, i, j + k) ? 1 : 0) !== pat[k]) { ok = false; break; }
    if (!ok) continue;
    // 範囲外は白とみなす（仕様どおり）
    const white = (a, b) => {
      for (let k = a; k < b; k++) if (k >= 0 && k < n && at(pass, i, k)) return false;
      return true;
    };
    if (white(j - 4, j)) p += 40;
    if (white(j + 7, j + 11)) p += 40;
  }
  // N4: 黒の割合
  let dark = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) dark++;
  p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}

/**
 * text を QR 行列にする。opts.mask を渡すとマスクを固定（検証用）。
 * 戻り値: { version, size, mask, modules: boolean[][] }
 */
export function encodeQR(text, opts = {}) {
  const bytes = utf8(text);
  const v = pickVersion(bytes.length);
  const n = 17 + 4 * v;
  const cw = buildCodewords(bytes, v);

  const mod = Array.from({ length: n }, () => new Array(n).fill(false));
  const fn = Array.from({ length: n }, () => new Array(n).fill(false));
  const setF = (r, c, val) => { if (r >= 0 && r < n && c >= 0 && c < n) { mod[r][c] = val; fn[r][c] = true; } };

  const finder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
      const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const dark = inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      setF(r0 + dr, c0 + dc, dark);
    }
  };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  for (let i = 8; i < n - 8; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
  const ap = ALIGN[v];
  for (const r of ap) for (const c of ap) {
    if ((r === 6 && c === 6) || (r === 6 && c === ap[ap.length - 1]) || (c === 6 && r === ap[ap.length - 1])) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      setF(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }
  // 形式情報の領域を予約、暗モジュール
  const reserve = (r, c) => { fn[r][c] = true; };
  for (let i = 0; i < 9; i++) { reserve(8, i); reserve(i, 8); }
  for (let i = 0; i < 8; i++) { reserve(8, n - 1 - i); reserve(n - 1 - i, 8); }
  setF(n - 8, 8, true);
  if (v >= 7) {
    const vi = bchVersion(v);
    for (let i = 0; i < 18; i++) {
      const bit = ((vi >>> i) & 1) === 1;
      const a = Math.floor(i / 3), b = (i % 3) + n - 11;
      setF(a, b, bit); setF(b, a, bit);
    }
  }

  // データの配置（右下から、2列ずつジグザグ）
  const dataBits = [];
  for (const b of cw) for (let i = 7; i >= 0; i--) dataBits.push((b >>> i) & 1);
  let bi = 0;
  let up = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < n; k++) {
      const r = up ? n - 1 - k : k;
      for (let dc = 0; dc < 2; dc++) {
        const c = right - dc;
        if (fn[r][c]) continue;
        mod[r][c] = bi < dataBits.length ? dataBits[bi] === 1 : false;
        bi++;
      }
    }
    up = !up;
  }

  const withMask = (mk) => {
    const m = mod.map((row) => row.slice());
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!fn[r][c] && MASKS[mk](r, c)) m[r][c] = !m[r][c];
    const f = bchFormat((0b00 << 3) | mk); // 誤り訂正 M = 00
    const bit = (i) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) m[i][8] = bit(i);
    m[7][8] = bit(6); m[8][8] = bit(7); m[8][7] = bit(8);
    for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) m[8][n - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) m[n - 15 + i][8] = bit(i);
    m[n - 8][8] = true;
    return m;
  };

  let best = null;
  if (opts.mask != null) {
    best = { mask: opts.mask, m: withMask(opts.mask) };
  } else {
    for (let mk = 0; mk < 8; mk++) {
      const m = withMask(mk);
      const p = penalty(m, n);
      if (!best || p < best.p) best = { mask: mk, m, p };
    }
  }
  return { version: v, size: n, mask: best.mask, modules: best.m };
}

/** 行列を "0101…" の行の配列にする（テストの固定値用）。 */
export function matrixToRows(q) {
  return q.modules.map((row) => row.map((x) => (x ? "1" : "0")).join(""));
}

/** SVG の path 文字列（黒モジュールを 1×1 の四角で）。viewBox は 0 0 (size+2*margin)。 */
export function qrSvgPath(q, margin = 4) {
  let d = "";
  for (let r = 0; r < q.size; r++) {
    let c = 0;
    while (c < q.size) {
      if (!q.modules[r][c]) { c++; continue; }
      let e = c;
      while (e < q.size && q.modules[r][e]) e++;
      d += `M${c + margin} ${r + margin}h${e - c}v1h${-(e - c)}z`;
      c = e;
    }
  }
  return d;
}

/** 完成した SVG 文字列（ライブラリ内で組み立て。外部の文字列は入らない）。 */
export function qrToSvg(text, { margin = 4, dark = "#222", light = "#fff" } = {}) {
  const q = encodeQR(text);
  const s = q.size + margin * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges">` +
    `<rect width="${s}" height="${s}" fill="${light}"/><path d="${qrSvgPath(q, margin)}" fill="${dark}"/></svg>`;
}
