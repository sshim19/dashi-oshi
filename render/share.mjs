/** 共有文と記録（localStorage）。文字だけ。個人情報は保存しない。 */
import { S } from "./strings.mjs";
import { STORAGE_MUTED, STORAGE_AI_LEVEL, STORAGE_LEFTY, STORAGE_SOLO_PREFIX, STORAGE_HINT, courseSeedFor } from "../engine/constants.mjs";

export function getJstDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const pick = (t) => Number(parts.find((p) => p.type === t)?.value);
  const year = pick("year");
  const month = pick("month");
  const day = pick("day");
  return { year, month, day, label: `${month}月${day}日`, seed: courseSeedFor(year, month, day) };
}

export function shareMessage({ date = getJstDate(), mineMs, theirsMs, verdict }) {
  const v = verdict === "win" ? S.shareWin : verdict === "lose" ? S.shareLose : S.shareDraw;
  return S.shareText(date.label, mineMs, theirsMs, v);
}

export function sharePageUrl(loc = globalThis.location) {
  if (!loc || loc.protocol === "file:" || !loc.origin || loc.origin === "null") return "";
  let path = String(loc.pathname || "/").replace(/\/index\.html$/i, "/");
  if (!path) path = "/";
  return `${loc.origin}${path}`;
}

export function tweetShareUrl({ text, url = "" }) {
  const p = new URLSearchParams();
  if (text) p.set("text", text);
  if (url) p.set("url", url);
  return `https://twitter.com/intent/tweet?${p.toString()}`;
}

export function lineShareUrl({ text, url = "" }) {
  return `https://line.me/R/share?text=${encodeURIComponent([text, url].filter(Boolean).join("\n"))}`;
}

function safe(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function loadMuted(storage = globalThis.localStorage) {
  return safe(() => storage.getItem(STORAGE_MUTED) === "1", false);
}
export function saveMuted(v, storage = globalThis.localStorage) {
  safe(() => storage.setItem(STORAGE_MUTED, v ? "1" : "0"));
}
export function loadLefty(storage = globalThis.localStorage) {
  return safe(() => storage.getItem(STORAGE_LEFTY) === "1", false);
}
export function saveLefty(v, storage = globalThis.localStorage) {
  safe(() => storage.setItem(STORAGE_LEFTY, v ? "1" : "0"));
}
export function loadAiLevel(storage = globalThis.localStorage) {
  const v = safe(() => storage.getItem(STORAGE_AI_LEVEL), null);
  return v === "novice" || v === "mid" || v === "skilled" ? v : "mid";
}
export function saveAiLevel(v, storage = globalThis.localStorage) {
  safe(() => storage.setItem(STORAGE_AI_LEVEL, v));
}
export function hintSeen(storage = globalThis.localStorage) {
  return safe(() => storage.getItem(STORAGE_HINT) === "1", false);
}
export function markHintSeen(storage = globalThis.localStorage) {
  safe(() => storage.setItem(STORAGE_HINT, "1"));
}

/** ひとりの記録（強さ別、日付ごとの最速）。 { w, l, d, best: { "YYYY-MM-DD": ms } } */
export function loadSolo(level, storage = globalThis.localStorage) {
  const raw = safe(() => storage.getItem(STORAGE_SOLO_PREFIX + level), null);
  const d = safe(() => JSON.parse(raw), null);
  if (!d || typeof d !== "object") return { w: 0, l: 0, d: 0, best: {} };
  const n = (x) => (Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
  const best = {};
  if (d.best && typeof d.best === "object") for (const [k, v] of Object.entries(d.best)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(v) && v > 0) best[k] = Math.round(v);
  return { w: n(d.w), l: n(d.l), d: n(d.d), best };
}
/** verdict: "win" | "lose" | "draw"。ms は自分のタイム（ゴールできなければ null）。dateKey は YYYY-MM-DD。 */
export function saveSolo(level, verdict, ms, dateKey, storage = globalThis.localStorage) {
  const cur = loadSolo(level, storage);
  if (verdict === "win") cur.w++;
  else if (verdict === "lose") cur.l++;
  else cur.d++;
  if (ms !== null && Number.isFinite(ms) && (!cur.best[dateKey] || ms < cur.best[dateKey])) cur.best[dateKey] = Math.round(ms);
  const keys = Object.keys(cur.best).sort();
  while (keys.length > 30) delete cur.best[keys.shift()];
  safe(() => storage.setItem(STORAGE_SOLO_PREFIX + level, JSON.stringify(cur)));
  return cur;
}
