// レースのセッション（DESIGN §6, §13 の契約）。1つの対戦相手との1試合ずつの進行を受け持つ。
// エンジンには依存しない。受け取るのは 時計・輸送路・（任意で）decodeState と コースの長さだけ。
//
//   const s = createRaceSession({ transport, role: "host"|"guest", now, setTimer, clearTimer, ver, random,
//                                 limits: { vMax, finFloorMs(course), courseLength }, decodeState, timeouts });
//
// 流れ（§6.4）: start → ack → cs×8 / cr → go(at) → 走る（st 15Hz、hit）→ fin 交換 → done（指紋の一致）→ result。
// 山車の位置は各端末が自分で決める。決めるのは「ゴール時刻 t」だけで、勝敗は両端末が同じ (tHost, tGuest) から
// adjudicate で出す。切断しても自分の走りは止まらない（このセッションは走りを止めない）。

import { PROTO_V, TIMEOUTS, ST_KEYS, parse, encode } from "./protocol.mjs";
import { TIE_MS, DNF_WAIT_MS, CAP_MS, adjudicate, digestOf } from "./adjudicate.mjs";
import { createClockSync, hostToGuest, SYNC_SAMPLES, SYNC_INTERVAL_MS } from "./clock-sync.mjs";

const STATES = ["connecting", "waiting", "ready", "playing", "lost", "closed"];
const MIN_SYNC_SAMPLES = 3;
const AUTO_FIN_GRACE_MS = 300;   // 自分のエンジンが最後のティックでゴールを知らせるのを待つ猶予（その間に届いた t は有効）

function defaultRandom() {
  const g = globalThis.crypto;
  if (g && g.getRandomValues) {
    const a = new Uint32Array(1);
    g.getRandomValues(a);
    return a[0] / 0x100000000;
  }
  return Math.random();
}

const r4 = (x) => Math.round(x * 10000) / 10000;

export function createRaceSession(opts) {
  const { transport, role, now: nowRaw, setTimer, clearTimer } = opts;
  if (role !== "host" && role !== "guest") throw new Error("role must be host or guest");
  const isHost = role === "host";
  const now = () => Math.round(nowRaw());
  const ver = opts.ver ?? "dev";
  const random = opts.random ?? defaultRandom;
  const T = { ...TIMEOUTS, ...(opts.timeouts || {}) };
  const decodeState = typeof opts.decodeState === "function" ? opts.decodeState : (m) => ({ ...m });

  // ---- 上限（§6.9）----
  const lim = opts.limits || {};
  const vMaxCm = Math.round((lim.vMax ?? 14) * 100);
  const lenOf = (course) => {
    try {
      const c = lim.courseLength;
      const v = typeof c === "function" ? c(course) : c;
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch { return null; }
  };
  const sMaxCm = (course) => Math.round(((lenOf(course) ?? 700) + 30) * 100);
  const finFloor = (course) => {
    try {
      if (typeof lim.finFloorMs === "function") {
        const v = lim.finFloorMs(course);
        if (Number.isFinite(v)) return v;
      }
    } catch { /* 下の既定へ */ }
    return (0.9 * (lenOf(course) ?? 640) / 10.9) * 1000;
  };

  // ---- 小さなイベント発信 ----
  const handlers = {};
  const handlerErrors = [];
  // start と go は「いまの試合の分」を覚えておき、あとから on した側にも一度だけ渡す
  // （ロビーから走りの画面へ渡す間に、相手の start が先に届いても取りこぼさない）
  const sticky = { start: null, go: null };
  const on = (ev, fn) => {
    (handlers[ev] ||= new Set()).add(fn);
    if (ev in sticky && sticky[ev]) {
      const payload = sticky[ev];
      queueMicrotask(() => {
        if (handlers[ev].has(fn) && sticky[ev] === payload) { try { fn(payload); } catch (e) { handlerErrors.push(e); } }
      });
    }
    return () => handlers[ev].delete(fn);
  };
  const emit = (ev, payload) => {
    if (ev === "start") { sticky.start = payload; sticky.go = null; }
    else if (ev === "go") sticky.go = payload;
    for (const fn of [...(handlers[ev] || [])]) {
      try { fn(payload); } catch (e) { handlerErrors.push(e); }
    }
  };

  // ---- 状態 ----
  let state = isHost ? "waiting" : "connecting";
  let closed = false;
  let peerId = null;
  const knownPeers = new Set();
  const helloSentTo = new Set();
  let lastHeard = now();
  let silent = false;
  let linkGone = false;
  let needSync = false;
  let pingN = 0;
  const pingSent = new Map();
  const rtts = [];                // 直近の往復時間（ping/pong、start/ack、cs/cr）

  // 試合ごと
  let matchId = null;
  let course = "";
  let hostSeat = 0;
  let matchCount = 0;
  let ackReceived = false;        // host: guest の ack を受けた（cs も ack の代わりになる）
  let startSentAt = 0;
  let csSeen = new Set();         // host: 答えた cs の i
  let goSent = false;             // host: go を送った
  let goAt = null;                // host 時計の at（host のみ意味がある）
  let goLocal = null;             // 自分の時計での走り開始（emit 済みのとき）
  let pendingAt = null;           // guest: 届いた go（まだ θ がなくて解決できない）
  let csSentAt = [];
  let csGot = new Set();
  const sync = createClockSync();
  let lastN = -1;
  let lastS = 0;
  let myFin = { have: false, t: null };
  let oppFin = { have: false, t: null };
  let myDigest = null;
  let theirDigest = null;
  let resultEmitted = false;
  let ended = false;
  let myRematch = false;
  let theirRematch = false;
  let hitWindow = [];
  let hitQ = 0;                   // 送る hit の通し番号
  let seenQ = new Set();          // 受けた hit の通し番号（重複を捨てる）

  const resetMatch = () => {
    cancelAll();
    sticky.start = null; sticky.go = null;
    matchId = null; course = ""; ackReceived = false; csSeen = new Set(); goSent = false; goAt = null; goLocal = null;
    pendingAt = null; csSentAt = []; csGot = new Set(); sync.reset();
    lastN = -1; lastS = 0; myFin = { have: false, t: null }; oppFin = { have: false, t: null };
    myDigest = null; theirDigest = null; resultEmitted = false; ended = false;
    myRematch = false; theirRematch = false; hitWindow = []; hitQ = 0; seenQ = new Set();
  };

  // ---- タイマー ----
  const timers = new Map();   // name → id
  const waits = new Map();    // 輸送路が切れている間は止める待ち: name → { ms, fn }
  const arm = (name, ms, fn) => {
    disarm(name);
    timers.set(name, setTimer(() => { timers.delete(name); if (!closed) fn(); }, Math.max(0, ms)));
  };
  const disarm = (name) => {
    if (timers.has(name)) { clearTimer(timers.get(name)); timers.delete(name); }
  };
  const armWait = (name, ms, fn) => {
    waits.set(name, { ms, fn });
    if (!linkGone) arm(name, ms, () => { waits.delete(name); fn(); });
  };
  const disarmWait = (name) => { waits.delete(name); disarm(name); };
  const suspendWaits = () => { for (const n of waits.keys()) disarm(n); };
  const resumeWaits = () => {
    for (const [n, w] of waits) arm(n, w.ms, () => { waits.delete(n); w.fn(); });
  };
  // 試合に関わるタイマーだけ片づける（join / heartbeat / hello / resume は残す）
  const MATCH_TIMERS = ["start-ack", "sync-total", "sync-wait", "await-start", "await-go", "go-resolve", "cs", "cap", "dnf", "fin-wait", "done"];
  function cancelAll() {
    for (const n of MATCH_TIMERS) disarmWait(n);
  }

  // ---- 送信 ----
  const sendRaw = (str) => {
    if (closed) return;
    try { transport.send(str); } catch { /* 送れなくても進行は止めない（再接続の sync で取り戻す） */ }
  };
  const send = (k, body, withM = true) => {
    if (peerId === null && k !== "hello") return;
    sendRaw(encode(k, withM ? matchId : "", body));
  };
  const sendHello = () => {
    sendRaw(JSON.stringify({ pv: PROTO_V, k: "hello", ver, ...(matchId ? { m: matchId } : {}) }));
  };

  // ---- 状態の切り替え ----
  const setState = (s) => {
    if (state === s) return;
    state = s;
    emit("state", s);
  };
  const idleState = () => (closed ? "closed" : matchId && !ended ? "playing" : "ready");

  function closeSession(reason, { notify } = {}) {
    if (closed) return;
    if (notify && peerId !== null) {
      try { transport.send(encode("bye", "", { why: notify })); } catch { /* 無視 */ }
    }
    closed = true;
    sticky.start = null; sticky.go = null;
    for (const id of timers.values()) clearTimer(id);
    timers.clear();
    waits.clear();
    state = "closed";
    emit("state", "closed");
    if (reason) emit("abort", { reason, ended });
    try { transport.close(); } catch { /* 無視 */ }
  }
  const abort = (reason) => closeSession(reason, { notify: reason === "left" ? undefined : reason });

  // ---- 往復時間 ----
  function noteRtt(ms) {
    if (!Number.isFinite(ms) || ms < 0) return;
    rtts.push(ms);
    if (rtts.length > 8) rtts.shift();
  }
  const minRtt = () => (rtts.length ? Math.min(...rtts) : null);

  // ---- 相手との結びつき ----
  function connected() {
    disarm("join");
    disarm("hello");
    const resumed = linkGone || silent || state === "lost";
    linkGone = false;
    silent = false;
    disarm("resume");
    if (matchId) {
      needSync = true;
      sendSync();
      resumeWaits();
      if (!isHost && !goLocal && pendingAt === null) { send("ack", {}); startSampling(); } // go 前に切れた: 時計あわせをやり直す
      if (resumed) { setState(idleState()); emit("resumed"); }
      else setState(idleState());
    } else {
      setState("ready");
      if (!isHost) {
        armWait("await-start", T.HELLO, () => abort("timeout"));
        send("sync", { have: buildHave() }, false);
      }
    }
  }

  function enterLost(sinceMs, byLeave) {
    if (closed) return;
    if (byLeave) { linkGone = true; suspendWaits(); }
    if (state !== "lost") {
      if (matchId || state === "ready") {
        setState("lost");
        emit("lost", { sinceMs });
      }
    }
    arm("resume", Math.max(0, T.RESUME - sinceMs), () => abort("timeout"));
  }

  function onPeerJoin(pid) {
    knownPeers.add(pid);
    helloSentTo.add(pid);
    sendHello();
    if (peerId === null && !matchId) arm("hello", T.HELLO, () => abort("timeout"));
  }

  function onPeerLeave(pid) {
    knownPeers.delete(pid);
    helloSentTo.delete(pid);
    if (pid !== peerId) return;
    peerId = null;
    if (closed) return;
    if (matchId) {
      enterLost(0, true);
    } else {
      silent = false;
      disarmWait("await-start");
      disarm("hello");
      setState(isHost ? "waiting" : "connecting");
      arm("join", T.JOIN, () => abort("timeout"));
    }
  }

  function handleHello(pid, msg) {
    if (closed) return;
    if (peerId !== null && pid !== peerId) {
      if (!(silent && matchId && msg.m === matchId)) return; // 3人目は無視
    }
    if (peerId === null && matchId && msg.m !== matchId) {
      // まだ ack を受けていないホストは、start が届かなかったゲスト（m なしの hello）も受け入れる
      if (!(isHost && !ackReceived && msg.m === "")) return;
    }
    if (msg.pv !== PROTO_V || msg.ver !== ver) { abort("version"); return; }
    const first = peerId !== pid;
    peerId = pid;
    lastHeard = now();
    if (!helloSentTo.has(pid)) { helloSentTo.add(pid); sendHello(); }
    if (first) connected();
    else if (silent) recovered();
  }

  function recovered() {
    silent = false;
    disarm("resume");
    if (state === "lost") { setState(idleState()); emit("resumed"); }
  }

  function onMessage(raw, pid) {
    if (closed) return;
    const p = parse(raw);
    if (!p.ok) return; // 壊れた・大きい・未知は黙って捨てる
    const msg = p.msg;
    if (msg.k === "hello") { handleHello(pid, msg); return; }
    if (pid !== peerId || peerId === null) return; // 3人目・未確認の相手は無視
    lastHeard = now();
    if (silent) recovered();
    dispatch(msg);
  }

  function dispatch(msg) {
    switch (msg.k) {
      case "ping": send("pong", { n: msg.n }, false); return;
      case "pong": {
        const at = pingSent.get(msg.n);
        if (at !== undefined) { pingSent.delete(msg.n); noteRtt(now() - at); }
        return;
      }
      case "bye": closeSession(msg.why === "left" ? "left" : msg.why); return;
      case "start": return onStart(msg);
      case "sync": return onSync(msg);
      default: break;
    }
    if (!matchId || msg.m !== matchId) return; // 別の試合・まだ始まっていない
    switch (msg.k) {
      case "ack": return onAck();
      case "cs": return onCs(msg);
      case "cr": return onCr(msg);
      case "go": return onGo(msg);
      case "st": return onSt(msg);
      case "hit": return onHit(msg);
      case "fin": return onFin(msg);
      case "done": return onDone(msg);
      case "rematch": return onRematchMsg(msg);
      default: return;
    }
  }

  // ---- 試合の開始 ----
  function startMatch(cfg) {
    if (!isHost || closed || state !== "ready" || matchId) return false;
    const c = cfg && cfg.course;
    if (typeof c !== "string" || !/^[0-9A-Za-z:_-]{1,40}$/.test(c)) throw new Error("course must be a short string");
    const seat = cfg.seat === 0 || cfg.seat === 1 ? cfg.seat : (matchCount % 2);
    resetMatch();
    matchCount++;
    matchId = String(Math.floor(random() * 1e8)).padStart(8, "0");
    course = c; hostSeat = seat;
    setState("playing");
    emit("start", { matchId, course, seat: hostSeat });
    startSentAt = now();
    send("start", { course, seat: hostSeat });
    armWait("start-ack", T.HELLO, () => abort("timeout"));
    return true;
  }

  function onStart(msg) {
    if (isHost) return;
    if (matchId && msg.m === matchId) { send("ack", {}); return; } // 重複: ack だけ返す
    if (matchId && !ended) return;                                  // 試合の最中に別の start は受けない
    resetMatch();
    matchId = msg.m; course = msg.course; hostSeat = msg.seat;
    disarmWait("await-start");
    setState("playing");
    emit("start", { matchId, course, seat: 1 - hostSeat });
    send("ack", {});
    armWait("await-go", T.HELLO + T.SYNC_WAIT, () => abort("timeout"));
    startSampling();
  }

  function onAck() {
    if (!isHost || ackReceived) return;
    ackReceived = true;
    noteRtt(now() - startSentAt);
    disarmWait("start-ack");
    armWait("sync-total", T.HELLO, () => abort("timeout"));
    arm("sync-wait", T.SYNC_WAIT, () => { if (csSeen.size >= MIN_SYNC_SAMPLES) sendGo(true); });
  }

  // ---- 時計あわせ（cs / cr）----
  function startSampling() {
    if (isHost || closed) return;
    sync.reset(); csSentAt = []; csGot = new Set();
    let i = 0;
    const step = () => {
      if (closed || goLocal !== null || peerId === null) return;
      if (i >= SYNC_SAMPLES) return;
      const t0 = now();
      csSentAt[i] = t0;
      send("cs", { i, t0 });
      i++;
      if (i < SYNC_SAMPLES) arm("cs", SYNC_INTERVAL_MS, step);
    };
    step();
  }

  function onCs(msg) {
    if (!isHost) return;
    if (!ackReceived) onAck(); // ack が届かなくても、cs は guest が start を受けた証拠
    send("cr", { i: msg.i, t0: msg.t0, t1: now() });
    if (msg.i < SYNC_SAMPLES) csSeen.add(msg.i);
    if (!goSent && csSeen.size >= SYNC_SAMPLES) sendGo(false);
  }

  function onCr(msg) {
    if (isHost) return;
    if (csSentAt[msg.i] !== msg.t0 || csGot.has(msg.i)) return;
    csGot.add(msg.i);
    const t3 = now();
    const s = sync.add(msg.t0, msg.t1, t3);
    if (s) noteRtt(s.rtt);
    if (pendingAt !== null) resolveGo();
  }

  // ---- go ----
  function sendGo(extended) {
    if (!isHost || goSent || closed || !matchId) return;
    const rtt = minRtt() ?? 300;
    const lead = Math.max(T.GO_LEAD, rtt * 2.5 + 1000) + (extended ? 1500 : 0);
    goSent = true;
    goAt = now() + Math.round(lead);
    disarmWait("sync-total");
    disarm("sync-wait");
    send("go", { at: goAt });
    startRun(goAt);
  }

  function onGo(msg) {
    if (isHost || goLocal !== null || pendingAt !== null) return;
    pendingAt = msg.at;
    resolveGo();
  }

  function resolveGo() {
    if (pendingAt === null || goLocal !== null) return;
    const best = sync.best();
    if (!best) { arm("go-resolve", T.HELLO, () => abort("timeout")); return; } // 標本が1つも来ていない。来るまで待つ
    disarm("go-resolve");
    disarmWait("await-go");
    disarm("cs");
    const at = Math.round(hostToGuest(pendingAt, best.theta));
    pendingAt = null;
    startRun(at);
  }

  function startRun(atLocal) {
    goLocal = atLocal;
    emit("go", { atLocalMs: atLocal });
    arm("cap", atLocal + CAP_MS + AUTO_FIN_GRACE_MS - now(), () => { if (!myFin.have) autoFin(); });
    if (oppFin.have && oppFin.t !== null) armDnf();
  }

  function armDnf() {
    if (goLocal === null || myFin.have || ended) return;
    arm("dnf", goLocal + oppFin.t + DNF_WAIT_MS + AUTO_FIN_GRACE_MS - now(), () => { if (!myFin.have) autoFin(); });
  }

  function autoFin() {
    if (finishRun(null)) emit("autoFin", { tMs: null });
  }

  // ---- 状態・ぶつかり（走り中）----
  // 本物のエンジンは、屋台からの押し出し（最大 2.4 m）や山車どうしの接触（最大 0.75 m）で 1 ティックのうちに大きく動く。
  // 結合のとき、片道 500±300ms の走りでこの余裕が 1 m では足りず、正しい走りが invalid で止まった（屋台のめり込みで 2.5 m 進んだ）。
  const D_MAX_CM = 900;    // 横の位置の上限（壁 6.9 m + 屋台・接触の押し出しが同じティックに出うる分）
  const S_SLACK_CM = 350;  // 位置の飛びの余裕（速さ上限 × 経過ティックに足す）
  function checkSt(m) {
    const n = m.n, s = m.s, d = m.d, a = m.a, v = m.v, b = m.b, u = m.u, p = m.p;
    return n >= 0 && n <= 12000 && s >= -500 && s <= sMaxCm(course) && Math.abs(d) <= D_MAX_CM && Math.abs(a) <= 1200 &&
      v >= 0 && v <= vMaxCm && b >= 0 && b <= 100 && u >= -100 && u <= 100 && p >= 0 && p <= 100;
  }

  function onSt(msg) {
    if (ended) return;
    if (!checkSt(msg)) { abort("invalid"); return; }
    if (msg.n <= lastN) return; // 古い・重複
    if (lastN >= 0) {
      const allowCm = (vMaxCm * (msg.n - lastN)) / 60 + S_SLACK_CM;
      if (msg.s - lastS > allowCm) { abort("invalid"); return; }
    }
    lastN = msg.n; lastS = msg.s;
    if (oppFin.have) return; // ゴールした山車はもう動かない
    const raw = {};
    for (const k of ST_KEYS) raw[k] = msg[k];
    let st;
    try { st = decodeState(raw); } catch { return; }
    emit("ghost", { n: msg.n, state: st, raw, recvAtLocalMs: now() });
  }

  function onHit(msg) {
    if (ended) return;
    if (Math.abs(msg.nx) > 3 || Math.abs(msg.ny) > 3 || msg.pen < 0 || msg.pen > 5 || msg.ov < 0 || msg.ov > 20) { abort("invalid"); return; }
    if (seenQ.has(msg.q)) return; // 重複して届いた同じ知らせ
    seenQ.add(msg.q);
    if (seenQ.size > 512) { const keep = [...seenQ].sort((a, b) => b - a).slice(0, 256); seenQ = new Set(keep); }
    const t = now();
    hitWindow = hitWindow.filter((x) => t - x < 1000);
    if (hitWindow.length >= 30) return; // 洪水は捨てる
    hitWindow.push(t);
    emit("hit", { nx: msg.nx, ny: msg.ny, pen: msg.pen, behind: msg.behind, ov: msg.ov });
  }

  function sendState(st) {
    if (closed || !matchId || ended || myFin.have || peerId === null || !st || typeof st !== "object") return false;
    const body = {};
    for (const k of ST_KEYS) {
      const x = Math.round(Number(st[k]));
      if (!Number.isFinite(x)) return false;
      body[k] = x;
    }
    send("st", body);
    return true;
  }

  function sendHit(info) {
    if (closed || !matchId || ended || peerId === null || !info || typeof info !== "object") return false;
    const nx = Number(info.nx), ny = Number(info.ny), pen = Number(info.pen), ov = Number(info.ov);
    if (![nx, ny, pen, ov].every(Number.isFinite)) return false;
    send("hit", { nx: r4(nx), ny: r4(ny), pen: r4(pen), behind: !!info.behind, ov: r4(ov), q: hitQ++ });
    return true;
  }

  // ---- ゴール（fin）と結果 ----
  function finishRun(tMs) {
    if (closed || !matchId || ended || myFin.have) return false;
    let t = tMs;
    if (t !== null) {
      if (typeof t !== "number" || !Number.isFinite(t) || t < 0) return false;
      t = Math.round(t);
      if (t > CAP_MS) t = null; // 上限を過ぎたらゴールできなかった扱い
      else if (oppFin.have && oppFin.t !== null && t > oppFin.t + DNF_WAIT_MS) t = null; // 相手のゴールから DNF_WAIT_MS を過ぎた
    }
    myFin = { have: true, t };
    disarm("cap"); disarm("dnf");
    send("fin", { t });
    if (!oppFin.have) armWait("fin-wait", T.FIN_WAIT, () => abort("timeout"));
    maybeDone();
    return true;
  }

  function onFin(msg) {
    if (ended) return;
    const t = msg.t;
    if (t !== null && (t < finFloor(course) || t > CAP_MS)) { abort("invalid"); return; }
    if (oppFin.have) {
      if (oppFin.t !== t) abort("invalid"); // 同じ試合に別のタイム
      return;
    }
    oppFin = { have: true, t };
    disarmWait("fin-wait");
    emit("oppFin", { tMs: t });
    if (t !== null && !myFin.have) armDnf();
    maybeDone();
  }

  const times = () => (isHost ? [myFin.t, oppFin.t] : [oppFin.t, myFin.t]);

  function maybeDone() {
    if (!myFin.have || !oppFin.have || myDigest !== null) return;
    const [tH, tG] = times();
    myDigest = digestOf(tH, tG);
    send("done", { d: myDigest });
    if (theirDigest === null) armWait("done", T.HELLO, () => abort("timeout"));
    checkDigest();
  }

  function onDone(msg) {
    if (theirDigest !== null) {
      if (theirDigest !== msg.d) abort("invalid");
      return;
    }
    theirDigest = msg.d;
    checkDigest();
  }

  function checkDigest() {
    if (resultEmitted || myDigest === null || theirDigest === null) return;
    if (myDigest !== theirDigest) { abort("desync"); return; }
    resultEmitted = true;
    ended = true;
    disarmWait("done");
    const [tHost, tGuest] = times();
    setState("ready");
    emit("result", { tHost, tGuest, winner: adjudicate(tHost, tGuest) });
  }

  // ---- もう一度 ----
  function rematch() {
    if (closed || !matchId || !ended || myRematch) return false;
    myRematch = true;
    send("rematch", { want: true });
    maybeRematch();
    return true;
  }
  function onRematchMsg(msg) {
    if (msg.want === false) { closeSession("left"); return; }
    theirRematch = true;
    maybeRematch();
  }
  function maybeRematch() {
    if (!ended || !myRematch || !theirRematch) return;
    resetMatch();
    setState("ready");
    emit("rematch");
    if (!isHost) armWait("await-start", T.HELLO, () => abort("timeout"));
  }

  // ---- つなぎ直し（sync）----
  function buildHave(re = 0) {
    return {
      re,
      st: isHost ? (ackReceived ? 1 : 0) : (matchId ? 1 : 0),
      go: isHost ? (goSent ? 1 : 0) : (goLocal !== null || pendingAt !== null ? 1 : 0),
      fin: oppFin.have ? 1 : 0,
      done: theirDigest !== null ? 1 : 0,
      n: lastN,
    };
  }
  function sendSync(re = 0) { if (matchId && peerId !== null) send("sync", { have: buildHave(re) }); }

  function onSync(msg) {
    if (!matchId || (msg.m !== "" && msg.m !== matchId)) return;
    if (msg.m !== "") needSync = false;
    const have = msg.have;
    if (!have.re && msg.m !== "") sendSync(1);
    if (myRematch) send("rematch", { want: true });
    if (isHost) {
      if (!have.st) send("start", { course, seat: hostSeat });
      if (goSent && !have.go) send("go", { at: goAt });
    } else if (!have.st) {
      send("ack", {});
    }
    if (myFin.have && !have.fin) send("fin", { t: myFin.t });
    if (myDigest !== null && !have.done) send("done", { d: myDigest });
  }

  // ---- 心拍 ----
  function tick() {
    if (closed) return;
    arm("heartbeat", T.HEARTBEAT, tick);
    if (peerId !== null) {
      const n = pingN++ & 0x7fffffff;
      pingSent.set(n, now());
      if (pingSent.size > 16) pingSent.delete(pingSent.keys().next().value);
      send("ping", { n }, false);
      if (needSync) sendSync();
      if (!silent && now() - lastHeard >= T.SILENCE && !linkGone) {
        silent = true;
        enterLost(now() - lastHeard, false);
      }
    } else if (knownPeers.size > 0) {
      sendHello();
    }
  }

  // ---- 外へ出すもの ----
  function leave() {
    if (closed) return;
    closeSession(null, { notify: "left" });
  }

  function connect(params) {
    let p;
    try { p = Promise.resolve(transport.connect(params)); } catch (e) { p = Promise.reject(e); }
    return p.then(() => true, () => { closeSession("unavailable"); return false; });
  }

  transport.onPeerJoin((pid) => onPeerJoin(pid));
  transport.onPeerLeave((pid) => onPeerLeave(pid));
  transport.onMessage((raw, pid) => onMessage(raw, pid));
  if (transport.onError) {
    transport.onError((err) => {
      const code = err && err.code;
      if (code === "room-full") closeSession("room-full");
      else if (code === "unavailable") closeSession("unavailable");
    });
  }
  arm("join", T.JOIN, () => abort("timeout"));
  arm("heartbeat", T.HEARTBEAT, tick);

  return {
    on, startMatch, sendState, sendHit, finish: finishRun, rematch, leave, connect,
    oneWayEstimateMs() { const r = minRtt(); return r === null ? 0 : Math.round(r / 2); },
    /** 中断のときにも使える、ここまでに分かっているゴール時刻。 */
    fins() { return { mine: { ...myFin }, theirs: { ...oppFin } }; },
    get state() { return state; },
    get role() { return role; },
    get matchId() { return matchId; },
    get course() { return course; },
    get seat() { return matchId ? (isHost ? hostSeat : 1 - hostSeat) : null; },
    get startLocalMs() { return goLocal; },
    get ended() { return ended; },
    get handlerErrors() { return handlerErrors; },
    STATES,
    TIE_MS,
  };
}
