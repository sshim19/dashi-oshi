// 通信メッセージの形（DESIGN §6.3）。JSON 文字列で送る。ここは「形」の検査だけを受け持つ。
// 中身の範囲（速さ・位置・ゴール時刻など）の検査は race-session が行う（違反は invalid で中断）。
//
// 受け取った文字列が壊れている・大きすぎる・種類が未知・項目の型が違う → parse は { ok:false } を返す
// （呼び出し側は黙って捨てる。状態は変えない）。未知の項目は取り除く。
//
// 設計との差: プロトコルの版を表す共通項目は `pv`（設計の `v`）。`st` の速さ `v` と名前がぶつかるため。
// `hit` には通し番号 `q` を付ける（重複して届いても、同じ知らせを 2 回渡さないため）。
// また `st` は通信量を抑えるため、項目名を付けず配列 `z = [n,s,d,a,v,b,u,p]` で送る（parse は項目名つきに戻す）。

import { CAP_MS } from "./adjudicate.mjs";

export const PROTO_V = 1;
export const MAX_MSG_BYTES = 4096;

/** 時間の決まり（ms）。DESIGN §6.8。 */
export const TIMEOUTS = Object.freeze({
  JOIN: 30000,          // T_JOIN: 相手が部屋に来るまで
  HELLO: 10000,         // T_HELLO: 入室から hello / start / ack / 時計あわせがそろうまで
  HEARTBEAT: 2000,      // T_HEARTBEAT: ping の間隔
  SILENCE: 6000,        // 3回ぶん音沙汰なしで「切れた」と見なす
  RESUME: 25000,        // T_RESUME: 切れたあと戻ってくるのを待つ
  FIN_WAIT: 27000,      // T_FIN_WAIT: 自分がゴールしてから相手の fin が来るまで（DNF 15秒 + 遅延余裕 12秒）
  GO_LEAD: 3000,        // T_GO_LEAD: go の時刻までの最短の余裕
  SYNC_WAIT: 3000,      // host が、時計あわせの 8 回を待つ上限（3 回以上そろっていれば進める）
});

export const KINDS = Object.freeze([
  "hello", "start", "ack", "cs", "cr", "go", "st", "hit", "fin", "done", "ping", "pong", "sync", "rematch", "bye",
]);

export const BYE_REASONS = Object.freeze(["left", "desync", "invalid", "version", "timeout"]);

export function byteLength(str) {
  // UTF-8 のバイト数（TextEncoder がなくても数えられる）
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

const isInt = (x, lo, hi) => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;
const isNum = (x, lo, hi) => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const MATCH_ID = /^\d{8}$/;
const VER = /^[0-9A-Za-z._+:-]{1,64}$/;
const COURSE = /^[0-9A-Za-z:_-]{1,40}$/;
const DIGEST = /^[0-9n|]{3,40}$/;
const BIG = 0x7fffffff;
const CLOCK_MAX = 1e15;

export const ST_KEYS = Object.freeze(["n", "s", "d", "a", "v", "b", "u", "p"]);

function parseHave(h) {
  if (!isObj(h)) return null;
  const f01 = (x) => x === 0 || x === 1;
  if (!f01(h.st) || !f01(h.go) || !f01(h.fin) || !f01(h.done)) return null;
  if (h.re !== undefined && !f01(h.re)) return null;
  if (!isInt(h.n, -1, BIG)) return null;
  return { st: h.st, go: h.go, fin: h.fin, done: h.done, re: h.re === 1 ? 1 : 0, n: h.n };
}

// 各種類の検査。戻り値は「取り出した項目」か null。m の扱いは m で決める。
const SCHEMAS = {
  hello: { m: "opt", f: (o) => (typeof o.ver === "string" && VER.test(o.ver) ? { ver: o.ver } : null) },
  start: {
    m: "req",
    f: (o) => (typeof o.course === "string" && COURSE.test(o.course) && (o.seat === 0 || o.seat === 1) ? { course: o.course, seat: o.seat } : null),
  },
  ack: { m: "req", f: () => ({}) },
  cs: { m: "req", f: (o) => (isInt(o.i, 0, 63) && isNum(o.t0, 0, CLOCK_MAX) ? { i: o.i, t0: o.t0 } : null) },
  cr: { m: "req", f: (o) => (isInt(o.i, 0, 63) && isNum(o.t0, 0, CLOCK_MAX) && isNum(o.t1, 0, CLOCK_MAX) ? { i: o.i, t0: o.t0, t1: o.t1 } : null) },
  go: { m: "req", f: (o) => (isNum(o.at, 0, CLOCK_MAX) ? { at: o.at } : null) },
  st: {
    m: "req",
    f: (o) => {
      const z = o.z;
      if (!Array.isArray(z) || z.length !== ST_KEYS.length) return null;
      const out = {};
      for (let i = 0; i < z.length; i++) {
        if (!isInt(z[i], -BIG, BIG)) return null;
        out[ST_KEYS[i]] = z[i];
      }
      return out;
    },
  },
  hit: {
    m: "req",
    f: (o) => {
      if (!isNum(o.nx, -1e6, 1e6) || !isNum(o.ny, -1e6, 1e6) || !isNum(o.pen, -1e6, 1e6) || !isNum(o.ov, -1e6, 1e6)) return null;
      if (typeof o.behind !== "boolean" || !isInt(o.q, 0, BIG)) return null;
      return { nx: o.nx, ny: o.ny, pen: o.pen, behind: o.behind, ov: o.ov, q: o.q };
    },
  },
  fin: { m: "req", f: (o) => (o.t === null || isInt(o.t, -BIG, BIG) ? { t: o.t } : null) },
  done: { m: "req", f: (o) => (typeof o.d === "string" && DIGEST.test(o.d) ? { d: o.d } : null) },
  ping: { m: "opt", f: (o) => (isInt(o.n, 0, BIG) ? { n: o.n } : null) },
  pong: { m: "opt", f: (o) => (isInt(o.n, 0, BIG) ? { n: o.n } : null) },
  sync: { m: "opt", f: (o) => { const h = parseHave(o.have); return h ? { have: h } : null; } },
  rematch: { m: "req", f: (o) => (typeof o.want === "boolean" ? { want: o.want } : null) },
  bye: { m: "opt", f: (o) => (BYE_REASONS.includes(o.why) ? { why: o.why } : null) },
};

/** 受信した文字列を検査する。{ ok:true, msg } か { ok:false, why }。例外は投げない。 */
export function parse(raw) {
  try {
    if (typeof raw !== "string") return { ok: false, why: "type" };
    if (raw.length > MAX_MSG_BYTES || byteLength(raw) > MAX_MSG_BYTES) return { ok: false, why: "size" };
    let o;
    try { o = JSON.parse(raw); } catch { return { ok: false, why: "json" }; }
    if (!isObj(o)) return { ok: false, why: "shape" };
    const k = o.k;
    if (typeof k !== "string" || !Object.prototype.hasOwnProperty.call(SCHEMAS, k)) return { ok: false, why: "kind" };
    // hello だけは版が違っても読む（バージョン違いを知らせるため）。ほかは版が合わなければ捨てる。
    if (k === "hello") {
      if (!isInt(o.pv, 0, 9999)) return { ok: false, why: "v" };
    } else if (o.pv !== PROTO_V) return { ok: false, why: "v" };
    const sc = SCHEMAS[k];
    let m = "";
    if (o.m === undefined || o.m === "") {
      if (sc.m === "req") return { ok: false, why: "m" };
    } else if (typeof o.m === "string" && MATCH_ID.test(o.m)) m = o.m;
    else return { ok: false, why: "m" };
    const body = sc.f(o);
    if (!body) return { ok: false, why: "fields" };
    return { ok: true, msg: { pv: o.pv, k, m, ...body } };
  } catch {
    return { ok: false, why: "error" };
  }
}

/** 送る文字列を作る。st だけは項目名を付けない配列にする。 */
export function encode(k, m, body = {}) {
  const o = { pv: PROTO_V, k };
  if (m) o.m = m;
  if (k === "st") return JSON.stringify({ ...o, z: ST_KEYS.map((key) => body[key]) });
  return JSON.stringify({ ...o, ...body });
}

export { CAP_MS };
