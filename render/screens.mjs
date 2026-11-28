/** DOM の画面（タイトル・ひとり・遊び方・結果・中断・通信が使えない）。文言は strings.mjs だけから。 */
import { S, verdictText } from "./strings.mjs";
import { LEVEL_IDS } from "../engine/constants.mjs";
import { drawGuideScene } from "./hand-guides.mjs";
import { loadSolo, shareMessage, sharePageUrl, tweetShareUrl, lineShareUrl, getJstDate } from "./share.mjs";

const SVG_X = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.6 3.5h4.6l4.3 5.9 5.1-5.9h2.4l-6.4 7.4 7 9.6h-4.6l-4.6-6.3-5.5 6.3H3.5l6.9-7.9-6.8-9.1z"/></svg>';
const SVG_LINE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 3.2c-5 0-9 3.2-9 7.2 0 3.6 3.2 6.5 7.5 7.1.3.1.7.2.8.5.1.3 0 .7 0 1l-.1.9c0 .3-.2 1 .9.5s5.8-3.4 7.9-5.8c1.5-1.6 2-3.2 2-4.2 0-4-4-7.2-9-7.2z"/></svg>';

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids) e.append(c);
  return e;
}

export function btn(label, onClick, cls = "btn") {
  const b = el("button", { type: "button", class: cls }, label);
  b.addEventListener("click", onClick);
  return b;
}

export function buildScreens(root, handlers) {
  const $ = (id) => root.querySelector(id);
  const refs = {
    title: $("#screen-title"),
    solo: $("#screen-solo"),
    how: $("#screen-how"),
    result: $("#screen-result"),
    abort: $("#screen-abort"),
    nonet: $("#screen-nonet"),
    portrait: $("#portrait"),
    guideCanvases: [],
  };
  // タイトル
  const leftyLabel = el("label", { class: "check" });
  const leftyBox = el("input", { type: "checkbox", id: "chk-lefty" });
  leftyBox.addEventListener("change", () => handlers.lefty(leftyBox.checked));
  leftyLabel.append(leftyBox, el("span", {}, S.lefty));
  refs.leftyBox = leftyBox;
  refs.title.append(
    el("h1", {}, S.title),
    el("p", { class: "lead" }, S.lead),
    el("div", { class: "btn-row" }, btn(S.btnSolo, handlers.solo, "btn btn-primary"), btn(S.btnSplit, handlers.split, "btn"), btn(S.btnNet, handlers.net, "btn")),
    el("p", { class: "note" }, S.titleNote),
    el("div", { class: "btn-row" }, btn(S.btnHow, handlers.how, "btn btn-small"), leftyLabel),
  );
  // ひとり
  const soloList = el("div", { class: "stack", id: "solo-levels" });
  refs.solo.append(el("h2", {}, S.soloTitle), soloList, el("div", { class: "btn-row" }, btn(S.btnBack, handlers.title, "btn btn-small")));
  refs.soloList = soloList;
  LEVEL_IDS.forEach((id) => {
    const b = el("button", { type: "button", class: "btn level-btn", "data-level": id }, el("span", {}, S.levelLabel[id]), el("small", {}, S.levelNote[id]));
    b.addEventListener("click", () => handlers.soloLevel(id));
    soloList.append(b);
  });
  refs.soloRecord = el("p", { class: "note", id: "solo-record" });
  refs.solo.insertBefore(refs.soloRecord, refs.solo.lastChild);
  // 遊び方
  const ol = el("ol", {});
  S.how.forEach((t) => ol.append(el("li", {}, t)));
  const guides = el("div", { class: "guides" });
  S.howGuide.forEach((label) => {
    const c = el("canvas", { width: "220", height: "124", "aria-hidden": "true" });
    refs.guideCanvases.push(c);
    guides.append(el("div", { class: "guide" }, c, el("span", {}, label)));
  });
  refs.how.append(el("h2", {}, S.howTitle), el("div", { class: "how-body" }, ol, guides), el("div", { class: "btn-row" }, btn(S.btnBack, handlers.title, "btn btn-small")));
  // 通信が使えない
  refs.nonet.append(
    el("p", { class: "lead" }, S.noNet),
    el("div", { class: "btn-row" }, btn(S.noNetSplit, handlers.split, "btn btn-primary"), btn(S.noNetSolo, handlers.solo, "btn"), btn(S.btnBack, handlers.title, "btn btn-small")),
  );
  // 縦向き
  refs.portrait.append(el("h2", {}, S.portraitTitle), el("p", {}, S.portraitBody));
  return refs;
}

export function animateGuides(refs, now) {
  refs.guideCanvases.forEach((c, i) => drawGuideScene(c.getContext("2d"), i, now));
}

export function showSoloRecords(refs) {
  const key = getJstDate().seed.slice("dashi-oshi:".length);
  const lines = LEVEL_IDS.map((id) => {
    const r = loadSolo(id);
    const parts = [];
    if (r.w + r.l + r.d > 0) parts.push(S.record(r.w, r.l, r.d));
    if (r.best[key]) parts.push(S.bestTime(S.levelLabel[id], r.best[key]));
    return parts.length ? `${S.levelLabel[id]} ${parts.join(" ・ ")}` : null;
  }).filter(Boolean);
  refs.soloRecord.textContent = lines.join(" ／ ");
}

/** 結果 */
export function renderResult(refs, race, v, { onAgain, onQuit, onNext, nextLevel }) {
  const root = refs.result;
  root.textContent = "";
  const mode = race.mode === "split" ? "split" : "full";
  const [tl, tr] = race.result ? [race.result.tHost, race.result.tGuest] : [null, null]; // host = 左
  const mineHost = race.mode === "net" ? race.role === "host" : race.seat === 0;
  const mine = mode === "split" ? tl : mineHost ? tl : tr;
  const theirs = mode === "split" ? tr : mineHost ? tr : tl;
  root.append(el("h2", {}, verdictText(mode, v)));
  if (mode === "split") {
    root.append(el("p", { class: "lead" }, tl !== null && tr !== null ? S.vsTimes(tl, tr) : `${S.left} ${tl === null ? S.dnf : S.timeOf(tl)} ／ ${S.right} ${tr === null ? S.dnf : S.timeOf(tr)}`));
  } else if (mine !== null && theirs !== null) {
    root.append(el("p", { class: "lead" }, S.vsTimes(mine, theirs)));
  } else {
    root.append(el("p", { class: "lead" }, `${S.me} ${mine === null ? S.dnf : S.timeOf(mine)} ／ ${S.opponent} ${theirs === null ? S.dnf : S.timeOf(theirs)}`));
  }
  if (v === "draw" && mine !== null && theirs !== null) root.append(el("p", { class: "note" }, S.drawNote));
  if (mode === "split") root.append(el("p", { class: "note" }, S.hitCountSplit(race.carts[0].hitS + race.carts[0].hitW, race.carts[1].hitS + race.carts[1].hitW)));
  else {
    const c = race.carts[race.seat];
    root.append(el("p", { class: "note" }, S.hitCount(c.hitS + c.hitW)));
  }
  if (nextLevel) {
    const p = el("div", { class: "prompt", id: "next-prompt" }, el("span", {}, S.nextLevel(S.levelLabel[nextLevel])), btn(S.yes, () => onNext(nextLevel), "btn btn-small btn-primary"), btn(S.keep, () => p.setAttribute("hidden", ""), "btn btn-small"));
    root.append(p);
  }
  const row = el("div", { class: "btn-row" }, btn(S.again, onAgain, "btn btn-primary"), btn(S.quit, onQuit, "btn"));
  if (mode !== "split" && mine !== null) {
    const text = shareMessage({ mineMs: mine, theirsMs: theirs, verdict: v });
    const url = sharePageUrl();
    const sh = el("span", { class: "share" });
    sh.append(el("a", { href: tweetShareUrl({ text, url }), target: "_blank", rel: "noopener noreferrer", "aria-label": S.shareX, html: SVG_X }));
    sh.append(el("a", { href: lineShareUrl({ text, url }), target: "_blank", rel: "noopener noreferrer", "aria-label": S.shareLine, html: SVG_LINE }));
    row.append(sh);
  }
  root.append(row);
}

/** 中断（通信）。raced が false のときは走っていない（部屋の失敗など）ので「走り直す」は出さない。 */
export function renderAbort(refs, reason, { onSolo, onAgain, onQuit, raced = false }) {
  const root = refs.abort;
  root.textContent = "";
  const msg = {
    left: S.abortLeft,
    timeout: S.abortTimeout,
    desync: S.abortDesync,
    invalid: S.abortInvalid,
    version: S.abortVersion,
    "room-full": S.abortRoomFull,
    unavailable: S.abortUnavailable,
  }[reason] || S.abortLost;
  const pre = !raced || reason === "version" || reason === "room-full" || reason === "unavailable";
  root.append(el("p", { class: "lead" }, msg));
  if (!pre) root.append(el("p", { class: "note" }, S.abortSoloNote));
  const row = el("div", { class: "btn-row" });
  row.append(btn(pre ? S.abortSoloFresh : S.abortSolo, onSolo, "btn btn-primary"));
  // バージョン違いは再読み込みが必要。通信不可もつなぎ直しは出さない。
  if (reason !== "version" && reason !== "unavailable") row.append(btn(S.abortAgain, onAgain, "btn"));
  row.append(btn(S.quit, onQuit, "btn"));
  root.append(row);
}
