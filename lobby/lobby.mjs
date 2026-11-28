// つなぐ画面（DOM）。play.mjs（トラックA）からはこの1つだけを動的 import する:
//   const { openLobby } = await import("./lobby/lobby.mjs");
//   const lobby = openLobby({ root, initialRoom, courseNow, onMatchReady({ role, session, suggested:{course} }), onFallback(kind), onCancel });
// 文字は textContent だけで入れる（受け取った文字列を HTML に流さない）。見た目は ui/lobby.css。

import { createLobbyController } from "./controller.mjs";
import { COPY, ACTION_LABEL } from "./copy.mjs";
import { PAD_ROWS, CODE_LENGTH } from "../net/codes.mjs";
import { encodeQR, qrSvgPath } from "../net/qr.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label, cls, onClick, attrs = {}) {
  const b = el("button", "lb-btn " + (cls || ""), label);
  b.type = "button";
  for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
  b.addEventListener("click", (ev) => { ev.preventDefault(); onClick(); });
  return b;
}

function qrElement(url) {
  const q = encodeQR(url);
  const margin = 2;
  const size = q.size + margin * 2;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", COPY.ariaQr);
  svg.setAttribute("class", "lb-qr-svg");
  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("width", String(size)); bg.setAttribute("height", String(size)); bg.setAttribute("fill", "#fff");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", qrSvgPath(q, margin)); path.setAttribute("fill", "#2b2118");
  svg.append(bg, path);
  return svg;
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* 下の方法へ */ }
  try {
    const ta = el("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand && document.execCommand("copy");
    ta.remove();
    return !!ok;
  } catch { return false; }
}

/**
 * openLobby({ root, initialRoom, courseNow?, onMatchReady, onFallback, onCancel, engine?{decodeState,courseLength}, ver?, createTransport?, clock?, readyDelayMs? })
 * 戻り値: { close(), controller }
 */
export function openLobby(opts) {
  const root = opts.root;
  root.classList.add("lb-root");
  root.hidden = false;
  root.setAttribute("lang", "ja");

  let ctl = null;
  let wrap = null;
  let refs = {};

  function mount(name, inner) {
    root.replaceChildren();
    wrap = el("div", "lb lb-" + name);
    wrap.dataset.screen = name;
    wrap.append(inner);
    root.append(wrap);
  }

  function header(text, { backTo } = {}) {
    const h = el("div", "lb-head");
    if (backTo) h.append(button(COPY.back, "lb-back", backTo, { "aria-label": COPY.back }));
    h.append(el("h2", "lb-title", text));
    return h;
  }

  const screens = {
    menu() {
      const box = el("div", "lb-panel lb-menu");
      box.append(header(COPY.title, { backTo: () => ctl.cancel() }));
      const row = el("div", "lb-choices");
      row.append(button(COPY.makeRoom, "lb-big", () => ctl.chooseHost()), button(COPY.joinRoom, "lb-big", () => ctl.chooseJoin()));
      box.append(row);
      mount("menu", box);
    },

    host({ code, url }) {
      const box = el("div", "lb-panel lb-host");
      box.append(header(COPY.hostHeading, { backTo: () => ctl.toMenu() }));
      const cols = el("div", "lb-cols");
      const left = el("div", "lb-col");
      left.append(el("div", "lb-label", COPY.codeLabel));
      const tiles = el("div", "lb-code");
      tiles.setAttribute("role", "text");
      tiles.setAttribute("aria-label", COPY.ariaCode + " " + [...code].join(" "));
      for (const ch of code) tiles.append(el("span", "lb-tile", ch));
      left.append(tiles);
      const wait = el("p", "lb-status lb-wait", COPY.waiting);
      wait.setAttribute("role", "status");
      left.append(wait);
      const right = el("div", "lb-col lb-side");
      const qr = el("div", "lb-qr");
      qr.append(qrElement(url));
      right.append(qr, el("div", "lb-label lb-qr-label", COPY.qrLabel));
      const actions = el("div", "lb-actions");
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        actions.append(button(COPY.share, "lb-sub", async () => {
          try { await navigator.share({ title: COPY.shareTitle, text: COPY.shareText, url }); } catch { /* 取り消しは何もしない */ }
        }));
      } else {
        const copyBtn = button(COPY.copy, "lb-sub", async () => {
          if (await copyText(url)) {
            copyBtn.textContent = COPY.copied;
            setTimeout(() => { copyBtn.textContent = COPY.copy; }, 1800);
          }
        });
        actions.append(copyBtn);
      }
      right.append(actions);
      cols.append(left, right);
      box.append(cols);
      mount("host", box);
    },

    join(props) {
      const box = el("div", "lb-panel lb-join");
      box.append(header(COPY.joinHeading, { backTo: () => ctl.toMenu() }));
      const cols = el("div", "lb-cols");
      const left = el("div", "lb-col");
      const slots = el("div", "lb-code lb-slots");
      refs.slots = [];
      for (let i = 0; i < CODE_LENGTH; i++) {
        const s = el("span", "lb-tile lb-slot", "");
        s.setAttribute("aria-label", COPY.ariaSlot + (i + 1));
        refs.slots.push(s);
        slots.append(s);
      }
      left.append(slots);
      const aux = el("div", "lb-aux");
      refs.enter = button(COPY.enter, "lb-go", () => ctl.submitJoin());
      aux.append(refs.enter, button(COPY.undo, "lb-sub", () => ctl.padBack()), button(COPY.clear, "lb-sub", () => ctl.padClear()));
      left.append(aux);
      const right = el("div", "lb-col lb-padwrap");
      const pad = el("div", "lb-pad");
      refs.keys = [];
      for (const row of PAD_ROWS) {
        for (const ch of row) {
          const k = button(ch, "lb-key", () => ctl.padPush(ch), { "aria-label": ch });
          refs.keys.push([ch, k]);
          pad.append(k);
        }
      }
      right.append(pad);
      cols.append(left, right);
      box.append(cols);
      mount("join", box);
      this.update("join", props);
    },

    connecting() {
      const box = el("div", "lb-panel lb-center");
      const p = el("p", "lb-status lb-wait lb-big-text", COPY.connecting);
      p.setAttribute("role", "status");
      box.append(p, button(COPY.back, "lb-sub", () => ctl.toMenu()));
      mount("connecting", box);
    },

    connected() {
      const box = el("div", "lb-panel lb-center");
      const p = el("p", "lb-status lb-ok lb-big-text", COPY.connected);
      p.setAttribute("role", "status");
      box.append(p);
      mount("connected", box);
    },

    failed({ message, actions }) {
      const box = el("div", "lb-panel lb-center lb-failed");
      const p = el("p", "lb-status lb-fail-text", message);
      p.setAttribute("role", "alert");
      box.append(p);
      const row = el("div", "lb-actions lb-fail-actions");
      for (const a of actions) {
        row.append(button(ACTION_LABEL[a], a === "retry" ? "lb-go" : "lb-sub", () => (a === "retry" ? ctl.retry() : ctl.fallback(a))));
      }
      box.append(row);
      mount("failed", box);
    },

    update(name, props) {
      if (name !== "join" || !refs.slots) return;
      for (let i = 0; i < CODE_LENGTH; i++) {
        refs.slots[i].textContent = props.value[i] || "";
        refs.slots[i].classList.toggle("lb-filled", i < props.value.length);
      }
      refs.enter.disabled = !props.complete;
      for (const [ch, k] of refs.keys) k.disabled = ctl.pad.value.length >= CODE_LENGTH || !ctl.pad.canPush(ch);
    },
  };

  const view = {
    show(name, props) { screens[name](props); },
    update(name, props) { if (name === "join" && wrap && wrap.dataset.screen === "join") screens.update(name, props); else screens[name](props); },
  };

  ctl = createLobbyController({ ...opts, view });
  ctl.start();
  return {
    controller: ctl,
    close() { ctl.destroy(); root.replaceChildren(); root.hidden = true; },
  };
}
