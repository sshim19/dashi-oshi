// 合言葉（ひらがな4文字）、URL 用の a–x 変換、五十音パッドの入力モデル。
// 使う文字は読み間違えにくい24字。24^4 = 331,776 通りから「しに」「くそ」を含む並びを除く。

export const APP_ID = "sshim19/dashi-oshi";
export const ROOM_PREFIX = "dashi-oshi:";
export const BASE_URL = "https://sshim19.github.io/dashi-oshi/";
export const CODE_LENGTH = 4;

export const KANA = Object.freeze([
  "あ", "い", "う", "え",
  "か", "く", "け",
  "し", "す", "せ", "そ",
  "た", "て", "と",
  "な", "に",
  "ふ",
  "ま", "み",
  "や", "ゆ", "よ",
  "ら", "り",
]);
export const FORBIDDEN = Object.freeze(["しに", "くそ"]);
const URL_LETTERS = "abcdefghijklmnopqrstuvwx"; // KANA と同じ順に a–x

/** 五十音パッド（6列×4行）。左上から右へ、KANA の順。 */
export const PAD_COLS = 6;
export const PAD_ROWS = Object.freeze(
  [0, 1, 2, 3].map((r) => Object.freeze(KANA.slice(r * PAD_COLS, r * PAD_COLS + PAD_COLS))),
);

export function hasForbidden(code) {
  for (const f of FORBIDDEN) if (code.includes(f)) return true;
  return false;
}

export function isValidCode(code) {
  if (typeof code !== "string" || code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!KANA.includes(ch)) return false;
  return !hasForbidden(code);
}

function defaultRandomInt(n) {
  const g = globalThis.crypto;
  if (g && g.getRandomValues) {
    const limit = Math.floor(0x100000000 / n) * n;
    const a = new Uint32Array(1);
    for (;;) { g.getRandomValues(a); if (a[0] < limit) return a[0] % n; }
  }
  return Math.floor(Math.random() * n);
}

/** randomInt(n) は 0..n-1 の整数を返す関数（テスト用に差し替えられる）。 */
export function generateCode(randomInt = defaultRandomInt) {
  for (;;) {
    let s = "";
    for (let i = 0; i < CODE_LENGTH; i++) s += KANA[randomInt(KANA.length)];
    if (!hasForbidden(s)) return s;
  }
}

export function toUrlCode(code) {
  if (!isValidCode(code)) throw new Error("bad room code");
  let s = "";
  for (const ch of code) s += URL_LETTERS[KANA.indexOf(ch)];
  return s;
}

/** a–x の4文字 → ひらがな。不正なら null。 */
export function fromUrlCode(letters) {
  if (typeof letters !== "string" || !/^[a-x]{4}$/.test(letters)) return null;
  let s = "";
  for (const ch of letters) s += KANA[URL_LETTERS.indexOf(ch)];
  return isValidCode(s) ? s : null;
}

export function roomUrl(code, base = BASE_URL) {
  return `${base}?r=${toUrlCode(code)}`;
}

/** "?r=abcd" / "r=abcd" / "abcd" / ひらがな4文字 のどれでも受け取り、合言葉（ひらがな）か null を返す。 */
export function parseRoomParam(input) {
  if (typeof input !== "string") return null;
  let v = input.trim();
  if (v.startsWith("?")) v = v.slice(1);
  if (v.includes("=") || v.includes("&")) {
    let found = null;
    for (const part of v.split("&")) {
      const [k, val] = part.split("=");
      if (k === "r") found = val;
    }
    if (found == null) return null;
    v = found;
  }
  if (isValidCode(v)) return v;
  return fromUrlCode(v);
}

export function roomName(code) {
  if (!isValidCode(code)) throw new Error("bad room code");
  return ROOM_PREFIX + code;
}

/**
 * 五十音パッドの入力モデル。
 * push: 1字足す（4字まで、禁止の並びになる字は受け付けない）
 * back: もどす（1字消す）  clear: けす（全部消す）
 */
export function createPad() {
  let value = "";
  return {
    get value() { return value; },
    get complete() { return value.length === CODE_LENGTH && isValidCode(value); },
    canPush(ch) {
      if (!KANA.includes(ch) || value.length >= CODE_LENGTH) return false;
      return !hasForbidden(value + ch);
    },
    push(ch) {
      if (!this.canPush(ch)) return false;
      value += ch;
      return true;
    },
    back() { value = value.slice(0, -1); },
    clear() { value = ""; },
  };
}
