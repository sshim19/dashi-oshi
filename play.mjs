/** 入力・描画・モード・画面遷移の配線。エンジンは engine/、描画は render/。通信は lobby/（トラック B）。 */
import { VIEW_W, VIEW_H, LEVEL_IDS, BUILD_ID, V_MAX } from "./engine/constants.mjs";
import { createRace, raceTick, raceSetLandscape, drainRaceEvents, verdict, raceReconnecting, runTime } from "./engine/race.mjs";
import { bindRaceSession } from "./engine/net-bind.mjs";
import { makeCourse } from "./engine/course.mjs";
import { decodeState } from "./engine/cart.mjs";
import { drawFrame } from "./render/draw.mjs";
import { S } from "./render/strings.mjs";
import { buildScreens, animateGuides, showSoloRecords, renderResult, renderAbort } from "./render/screens.mjs";
import { createFx, spawnDust, kickShake, stepFx } from "./render/fx.mjs";
import { sfx, setMuted, unlock } from "./render/sound.mjs";
import { getJstDate, loadMuted, saveMuted, loadLefty, saveLefty, loadAiLevel, saveAiLevel, saveSolo, hintSeen, markHintSeen } from "./render/share.mjs";
import { layoutFor } from "./render/view.mjs";

const $ = (id) => document.getElementById(id);
const canvas = $("game");
const ctx = canvas.getContext("2d");
const view = $("view");
const btnMute = $("btn-mute");

const ui = { now: 0, fx: createFx(), showHints: false, reconnecting: false, reconnectingNow: false };
const refs = buildScreens(document, {
  solo: () => showSoloSelect(),
  split: () => startSplit(),
  net: () => startNet(),
  how: () => showScreen("how"),
  title: () => showScreen("title"),
  soloLevel: (id) => startSolo(id),
  lefty: (v) => {
    lefty = v;
    saveLefty(v);
  },
});

let race = null;
let net = null; // { game, lobby, abortReason, role }
let lobbyExtras = {}; // テスト用: createTransport / clock など
let screen = "title";
let muted = loadMuted();
let lefty = loadLefty();
let inbox = [];
let resultShown = false;
let abortShown = false;
let lastSoloLevel = loadAiLevel();
let soloSeat = 0;
let beatT = 0;
let lastMode = "solo";

function dateInfo() {
  return getJstDate();
}

/** 通信セッションに渡すエンジンの契約（デコード・コースの長さ。長さの範囲検査に使う）。 */
const courseLens = new Map();
const netEngine = {
  decodeState,
  courseLength(id) {
    if (!courseLens.has(id)) {
      let L = null;
      try {
        L = makeCourse(id).L;
      } catch {
        /* 長さが分からなければ session の既定の範囲で検査する */
      }
      courseLens.set(id, L);
    }
    return courseLens.get(id);
  },
};

/* ---------- 画面 ---------- */

const PANELS = ["title", "solo", "how", "result", "abort", "nonet"];

function showScreen(name) {
  screen = name;
  PANELS.forEach((p) => {
    refs[p].hidden = p !== name;
  });
  view.classList.toggle("on-panel", PANELS.includes(name));
  view.classList.toggle("is-playing", name === "play");
  if (name !== "play") view.classList.remove("mode-split");
  if (name === "solo") showSoloRecords(refs);
  if (name !== "play") ui.reconnecting = false;
}

function hideAllPanels() {
  showScreen("play");
}

function showSoloSelect() {
  showScreen("solo");
  refs.soloList.querySelector(`[data-level="${lastSoloLevel}"]`)?.focus?.({ preventScroll: true });
}

/* ---------- 競走の開始 ---------- */

function setRace(r) {
  race = r;
  resultShown = false;
  abortShown = false;
  inbox = [];
  beatT = 0;
  ui.fx = createFx();
  ui.showHints = !hintSeen() && r.mode !== "net";
  view.classList.toggle("mode-split", r.mode === "split");
  raceSetLandscape(r, !isPortrait());
  hideAllPanels();
  sfx.start();
}

function startSolo(level, opts = {}) {
  disposeNet();
  unlock();
  lastSoloLevel = level;
  lastMode = "solo";
  saveAiLevel(level);
  setRace(createRace({ mode: "solo", seed: opts.seed || dateInfo().seed, level, seat: opts.seat ?? soloSeat, lefty, aiOver: opts.aiOver }));
}

function startSplit(opts = {}) {
  disposeNet();
  unlock();
  lastMode = "split";
  setRace(createRace({ mode: "split", seed: opts.seed || dateInfo().seed, lefty }));
}

function closeLobbyUi() {
  const root = $("lobby");
  if (!root) return;
  try {
    net?.lobby?.close?.();
  } catch {
    /* 引き渡し後は session を触らない。失敗しても画面だけ閉じる */
  }
  root.textContent = "";
  root.hidden = true;
}

function disposeNet() {
  if (net) {
    try {
      net.game?.session?.leave?.();
    } catch {
      /* ignore */
    }
    try {
      net.lobby?.close?.();
    } catch {
      /* ignore */
    }
  }
  net = null;
  const root = $("lobby");
  if (root) {
    root.textContent = "";
    root.hidden = true;
  }
}

function onNetInfo(e) {
  if (e.type === "lost") ui.reconnecting = true;
  if (e.type === "resumed") ui.reconnecting = false;
  if (e.type === "abort" && net) {
    net.abortReason = e.reason;
    // 走る前、または結果を見ているあいだ（もう一度を待っている）に切れたときは、ここで知らせる
    if (!race || screen === "result") showAbort(e.reason);
  }
  if (e.type === "rematch" && net) {
    // 両方が「もう一度」を押した。ホストが同じ今日のコースで始める（席はセッションが入れ替える）
    net.abortReason = null;
    if (net.role === "host") net.game?.session?.startMatch?.({ course: dateInfo().seed });
  }
}

async function startNet(initialRoom = null) {
  unlock();
  disposeNet();
  hideAllPanels();
  race = null;
  resultShown = false;
  abortShown = false;
  lastMode = "net";
  let mod;
  try {
    mod = await import("./lobby/lobby.mjs");
  } catch {
    showScreen("nonet");
    return;
  }
  const root = $("lobby");
  root.hidden = false;
  net = { game: null, lobby: null, role: null };
  net.lobby = mod.openLobby({
    root,
    initialRoom,
    courseNow: () => dateInfo().seed,
    engine: netEngine,
    ver: BUILD_ID,
    ...lobbyExtras,
    onMatchReady({ role, session: sess, suggested }) {
      closeLobbyUi();
      net.role = role;
      net.game = bindRaceSession({
        session: sess,
        role,
        now: lobbyExtras.now || (() => Date.now()),
        lefty,
        onMatch: (r) => setRace(r),
        onInfo: onNetInfo,
      });
      // ホストは、自分の端末の今日のコースで試合を始める（go は時計あわせのあとにセッションが送る）
      if (role === "host") sess.startMatch({ course: suggested?.course || dateInfo().seed });
    },
    onFallback(kind) {
      closeLobbyUi();
      if (kind === "local") startSplit();
      else showSoloSelect();
    },
    onCancel() {
      closeLobbyUi();
      disposeNet();
      showScreen("title");
    },
  });
}

function quitToTitle() {
  disposeNet();
  race = null;
  $("lobby").textContent = "";
  showScreen("title");
}

/* ---------- 入力 ---------- */

function toLogical(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: ((ev.clientX - r.left) * VIEW_W) / r.width, y: ((ev.clientY - r.top) * VIEW_H) / r.height };
}

canvas.addEventListener("pointerdown", (ev) => {
  if (screen !== "play") return;
  ev.preventDefault();
  unlock();
  const p = toLogical(ev);
  inbox.push({ type: "down", id: ev.pointerId, x: p.x, y: p.y });
});
window.addEventListener("pointermove", (ev) => {
  if (screen !== "play") return;
  const p = toLogical(ev);
  inbox.push({ type: "move", id: ev.pointerId, x: p.x, y: p.y });
});
for (const t of ["pointerup", "pointercancel"]) {
  window.addEventListener(t, (ev) => {
    if (screen !== "play") return;
    const p = toLogical(ev);
    inbox.push({ type: t === "pointerup" ? "up" : "cancel", id: ev.pointerId, x: p.x, y: p.y });
  });
}
for (const t of ["touchstart", "touchmove"]) canvas.addEventListener(t, (e) => e.preventDefault(), { passive: false });
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("gesturestart", (e) => e.preventDefault());

btnMute.addEventListener("click", () => {
  muted = !muted;
  applyMute();
  saveMuted(muted);
});

function applyMute() {
  setMuted(muted);
  btnMute.setAttribute("aria-pressed", muted ? "true" : "false");
  btnMute.setAttribute("aria-label", muted ? S.unmute : S.mute);
}

/* ---------- 縦向き ---------- */

function isPortrait() {
  return window.innerHeight > window.innerWidth;
}

function applyOrientation() {
  const p = isPortrait();
  refs.portrait.hidden = !p;
  if (race) raceSetLandscape(race, !p);
  if (p) inbox = [];
}
window.addEventListener("resize", () => {
  applyOrientation();
  fitView();
});
window.addEventListener("orientationchange", applyOrientation);

function fitView() {
  const w = view.getBoundingClientRect().width;
  view.style.setProperty("--u", `${w / VIEW_W}px`);
}

/* ---------- ループ ---------- */

function seatScreenPos(seat) {
  if (!race) return { x: 422, y: 206 };
  const c = race.carts[seat];
  if (race.mode === "split") return { x: layoutFor("split").views[seat].cx + c.d * 7, y: 206 };
  const L = layoutFor("full", race.lefty).views[0];
  if (seat === race.seat) return { x: L.cx + c.d * 7, y: 206 };
  const gap = c.s - race.carts[race.seat].s;
  return { x: L.cx + c.d * 7, y: Math.max(60, Math.min(220, 206 - gap * 7)) };
}

function handleRaceEvents() {
  for (const e of drainRaceEvents(race)) {
    if (e.type === "stall") {
      const p = seatScreenPos(e.seat);
      spawnDust(ui.fx, p.x, p.y - 12, 16);
      kickShake(ui.fx, 0.9);
      sfx.stall();
    } else if (e.type === "wall") {
      const p = seatScreenPos(e.seat);
      spawnDust(ui.fx, p.x, p.y, 7, "rgba(210,190,160,");
      kickShake(ui.fx, 0.6);
      sfx.wall();
    } else if (e.type === "bump") {
      const p = seatScreenPos(e.seat);
      spawnDust(ui.fx, p.x, p.y - 4, 6);
      kickShake(ui.fx, 0.5);
      sfx.bump();
    } else if (e.type === "beat") sfx.count(e.n);
    else if (e.type === "finish") {
      if (race.mode === "split" || e.seat === race.seat) sfx.goal();
    } else if (e.type === "phase" && e.phase === "finish") {
      const v = verdict(race);
      if (race.mode === "split" || v === "win") sfx.win();
      else if (v === "lose") sfx.lose();
    }
  }
}

function stepOnce(dt, events) {
  if (!race) return;
  raceTick(race, events, dt);
  handleRaceEvents();
  if (net?.game) net.game.pump();
  // 走りの拍（速いほど速く）
  if (race.phase === "run") {
    const vs = race.mode === "split" ? Math.max(race.carts[0].v, race.carts[1].v) : race.carts[race.seat].v;
    beatT += dt * (0.8 + 2.6 * (vs / V_MAX));
    if (beatT >= 1 && vs > 0.5) {
      beatT = 0;
      sfx.beat(vs / V_MAX);
    }
  }
}

function afterTick() {
  if (!race) return;
  ui.reconnectingNow = raceReconnecting(race);
  if (race.phase === "result" && !resultShown) {
    resultShown = true;
    const v = verdict(race);
    let next = null;
    if (race.mode === "solo") {
      const mine = race.seat === 0 ? race.fin[0] : race.fin[1];
      saveSolo(race.level, v, mine, dateInfo().seed.slice("dashi-oshi:".length));
      if (v === "win") {
        const i = LEVEL_IDS.indexOf(race.level);
        if (i >= 0 && i < LEVEL_IDS.length - 1) next = LEVEL_IDS[i + 1];
      }
    }
    markHintSeen();
    renderResult(refs, race, v, { onAgain: () => again(), onQuit: quitToTitle, onNext: (lv) => startSolo(lv), nextLevel: next });
    if (race.mode === "net" && net?.game) beginRematchUi();
    showScreen("result");
    view.classList.remove("mode-split");
  }
  if (race.phase === "aborted" && !abortShown) showAbort(race.abortReason || net?.abortReason || "lost");
}

function showAbort(reason) {
  abortShown = true;
  const raced = !!(race && (race.phase === "run" || race.phase === "goal" || race.phase === "finish" || race.phase === "aborted" || (race.tick && race.tick > 0)));
  renderAbort(refs, reason, {
    raced,
    onSolo: () => startSolo(lastSoloLevel),
    onAgain: () => {
      disposeNet();
      startNet();
    },
    onQuit: quitToTitle,
  });
  showScreen("abort");
}

/** 通信の結果画面: 「もう一度」は同じ相手と続ける（相手も押したら始まる）。 */
function beginRematchUi() {
  const b = refs.result.querySelector(".btn-primary");
  if (b) b.dataset.again = "net";
}

function again() {
  if (!race) return;
  if (race.mode === "solo") {
    soloSeat = 1 - soloSeat; // 左右を入れ替える
    startSolo(race.level);
  } else if (race.mode === "split") startSplit();
  else if (net?.game?.session?.rematch?.()) {
    // 相手の返事を待つ（相手が「やめる」を押すと、切れた知らせが出る）
    const b = refs.result.querySelector('[data-again="net"]');
    if (b) {
      b.disabled = true;
      b.textContent = S.rematchWaiting;
    }
  } else {
    disposeNet();
    startNet();
  }
}

let last = performance.now();
let paused = false;
function frame(ts) {
  const real = Math.min(2, Math.max(0, (ts - last) / 1000));
  last = ts;
  if (real > 0 && !paused) advance(real);
  requestAnimationFrame(frame);
}

function advance(sec) {
  let rem = sec;
  let first = true;
  while (rem > 1e-9) {
    const step = Math.min(rem, 1 / 30);
    stepOnce(step, first ? inbox : null);
    if (first) inbox = [];
    first = false;
    rem -= step;
    ui.now += step;
    stepFx(ui.fx, step);
  }
  afterTick();
  if (screen === "how") animateGuides(refs, ui.now);
  draw();
}

function draw() {
  if (race && (screen === "play" || screen === "result" || screen === "abort")) drawFrame(ctx, race, ui);
  else drawFrame(ctx, null, ui);
}

/* ---------- 起動 ---------- */

function boot() {
  document.documentElement.lang = "ja";
  canvas.setAttribute("aria-label", S.canvasLabel);
  refs.leftyBox.checked = lefty;
  applyMute();
  fitView();
  applyOrientation();
  showScreen("title");
  const q = new URLSearchParams(location.search).get("r");
  if (q) startNet(q);
  draw();
  requestAnimationFrame((t) => {
    last = t;
    requestAnimationFrame(frame);
  });
}

/** テスト・確認用（出荷するページでは window に載せない）。同じモジュールを import() すると同じ実体が取れる。 */
export function getPlayApi() {
  return {
    get race() {
      return race;
    },
    get screen() {
      return screen;
    },
    get net() {
      return net;
    },
    get ui() {
      return ui;
    },
    advance,
    inject(events) {
      inbox.push(...events);
    },
    pause(v = true) {
      paused = !!v;
    },
    startSolo,
    startSplit,
    startNet,
    showScreen,
    afterTick,
    draw,
    setRace,
    buildId: BUILD_ID,
    runTime: () => (race ? runTime(race) : 0),
  };
}

/** テスト用の起動。lobby に createTransport / clock などを渡せる。 */
export function bootPlay(opts = {}) {
  if (opts.lobby) lobbyExtras = { ...opts.lobby };
  boot();
  return getPlayApi();
}

if (!globalThis.__DASHI_NO_BOOT__) boot();
