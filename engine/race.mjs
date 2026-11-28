/** 1 回の競走（DESIGN.md §5〜§7）。ひとり（押し手）・同じ端末（分割）・通信の 3 つを同じ流れで進める。
 *  エンジンは生のポインタ列だけを見る。描画・DOM・音は知らない。 */
import { K, DT, T_INTRO, T_COUNT, T_FINISH, DNF_WAIT_S, CAP_S, START_D, RIGHT_X0 } from "./constants.mjs";
import { makeCourse } from "./course.mjs";
import { newCart, step, encodeState } from "./cart.mjs";
import { hitWorld, HIT_STALL, HIT_WALL } from "./collide.mjs";
import { bumpSelf, bumpFromMsg } from "./contact.mjs";
import { ghostAt, smoothGhost, GHOST_LOST_S } from "./ghost.mjs";
import { createPad, routeEvents } from "./pad.mjs";
import { createPusher } from "./ai.mjs";
import { hashSeed } from "./rng.mjs";
import { adjudicate } from "../net/adjudicate.mjs";

const NO_INPUT = { u: 0, p: 0 };

/**
 * @param {object} o
 * @param {"solo"|"split"|"net"} o.mode
 * @param {string} o.seed コースのシード文字列（dashi-oshi:YYYY-MM-DD）
 * @param {"novice"|"mid"|"skilled"} [o.level] 押し手の強さ（ひとり）
 * @param {0|1} [o.seat] 自分の側（0=左, 1=右）。分割では使わない
 * @param {"host"|"guest"} [o.role] 通信のとき
 * @param {boolean} [o.lefty] 左手で押す（フル画面のパッドを左半分に）
 * @param {object} [o.aiOver] テスト用: 押し手の上書き
 */
export function createRace(o) {
  const mode = o.mode;
  const course = makeCourse(o.seed);
  const seat = mode === "split" ? -1 : o.seat ?? 0;
  const x0Full = o.lefty ? 0 : RIGHT_X0;
  const pads = [null, null];
  if (mode === "split") {
    pads[0] = createPad(0);
    pads[1] = createPad(RIGHT_X0);
  } else pads[seat] = createPad(x0Full);
  const race = {
    mode,
    seed: o.seed,
    course,
    L: course.L,
    level: o.level || "mid",
    seat,
    role: o.role || null,
    lefty: !!o.lefty,
    carts: [newCart(-START_D), newCart(START_D)],
    pads,
    ai: null,
    aiSeat: -1,
    phase: "intro", // intro → count → run → finish → result（または aborted）
    clock: 0,
    runStart: mode === "net" ? null : T_INTRO + T_COUNT,
    tick: 0,
    landscape: true,
    inputs: [NO_INPUT, NO_INPUT],
    events: [],
    outbox: [],
    fin: [null, null], // ミリ秒の整数（ゴール時刻）
    finKnown: [false, false],
    result: null, // { tHost, tGuest, winner: "host"|"guest"|"draw" }
    finishAt: null,
    abortReason: null,
    beat: -1,
    // 通信
    opp: { last: null, recvClock: 0, raw: null, view: null, oneWayS: 0.1, lastRecvClock: -99 },
    oppFinMs: undefined, // undefined=未着, null=ゴールできず, 数=ms
    lost: false,
    stats: { bumpsSent: 0, bumpsGot: 0 },
  };
  if (mode === "solo") {
    race.aiSeat = 1 - seat;
    race.ai = createPusher({ level: race.level, seed: hashSeed(`${o.seed}:ai:${race.level}`), over: o.aiOver, profile: "pusher" });
  }
  return race;
}

function emit(race, type, extra) {
  race.events.push({ type, ...extra });
}

export function drainRaceEvents(race) {
  const e = race.events;
  race.events = [];
  return e;
}

function setPhase(race, ph) {
  if (race.phase === ph) return;
  race.phase = ph;
  emit(race, "phase", { phase: ph });
}

export function raceSetLandscape(race, on) {
  race.landscape = !!on;
  if (!on) for (const p of race.pads) p?.release();
}

/** 通信: 走りの開始まであと何秒か（セッションの go から）。 */
export function raceNetGo(race, inSec) {
  if (race.mode !== "net" || race.runStart !== null) return;
  race.runStart = race.clock + Math.max(0, inSec);
}

/** 通信: 相手の最新の状態（decodeState 済み）。recvAgoSec は届いてから何秒たったか。 */
export function raceNetGhost(race, state, recvAgoSec = 0) {
  const o = race.opp;
  if (o.last && state.n < o.last.n) return; // 古いものは捨てる
  o.last = state;
  o.recvClock = race.clock - Math.max(0, recvAgoSec);
  o.lastRecvClock = race.clock;
}

export function raceSetOneWay(race, sec) {
  if (Number.isFinite(sec)) race.opp.oneWayS = Math.max(0, Math.min(1, sec));
}

/** 通信: 相手から「当たった」。自分に一度だけ反映する。 */
export function raceNetHit(race, msg) {
  if (race.mode !== "net" || race.phase !== "run") return false;
  const me = race.carts[race.seat];
  if (me.fin !== null) return false;
  const ok = bumpFromMsg(me, msg, race.course);
  if (ok) {
    race.stats.bumpsGot++;
    emit(race, "bump", { seat: race.seat });
  }
  return ok;
}

export function raceNetOppFin(race, tMs) {
  race.oppFinMs = tMs === null ? null : Math.round(tMs);
}

export function raceNetResult(race, r) {
  if (race.result) return;
  race.result = { tHost: r.tHost, tGuest: r.tGuest, winner: r.winner };
  race.finishAt = race.clock;
  if (race.phase === "run" || race.phase === "count" || race.phase === "intro") setPhase(race, "finish");
}

export function raceAbort(race, reason) {
  if (race.phase === "result" && race.result) return;
  race.abortReason = reason;
  setPhase(race, "aborted");
}

export function raceSetLost(race, lost) {
  race.lost = !!lost;
}

/** 相手を待っている間の表示用: 自分がゴールして、結果がまだ。 */
export function raceWaiting(race) {
  if (race.mode === "net") return race.finKnown[race.seat] && !race.result && race.phase === "run";
  return false;
}

/** 通信のつなぎ直し表示（2 秒以上届いていない）。 */
export function raceReconnecting(race) {
  if (race.mode !== "net" || race.phase !== "run") return false;
  if (race.oppFinMs !== undefined) return false;
  return race.lost || (race.opp.last && race.clock - race.opp.lastRecvClock > GHOST_LOST_S);
}

/** 走り開始からの秒数（まだなら負）。 */
export function runTime(race) {
  return race.runStart === null ? -T_COUNT - 1 : race.tick * DT;
}

/** 勝ち負けを、見る側から。solo/net: win | lose | draw。split: left | right | draw。 */
export function verdict(race) {
  const r = race.result;
  if (!r) return null;
  if (r.winner === "draw") return "draw";
  if (race.mode === "split") return r.winner === "host" ? "left" : "right";
  const mineIsHost = race.mode === "net" ? race.role === "host" : race.seat === 0;
  return (r.winner === "host") === mineIsHost ? "win" : "lose";
}

function mkSnap(c) {
  return { s: c.s, d: c.d, v: c.v, psi: c.psi, pb: c.pb };
}

function finishCheck(race, i, s0) {
  const c = race.carts[i];
  if (c.fin !== null || c.s < race.L) return;
  c.fin = c.t - DT * ((c.s - race.L) / Math.max(1e-6, c.s - s0));
  race.fin[i] = Math.round(c.fin * 1000);
  race.finKnown[i] = true;
  emit(race, "finish", { seat: i, tMs: race.fin[i] });
  if (race.mode === "net" && i === race.seat) race.outbox.push({ kind: "fin", tMs: race.fin[i] });
}

function runOneTick(race) {
  const course = race.course;
  const L = race.L;
  const n = race.tick;
  const frozen = race.phase !== "run";
  const mode = race.mode;
  const carts = race.carts;
  const pre = [mkSnap(carts[0]), mkSnap(carts[1])];
  const s0 = [carts[0].s, carts[1].s];
  const inputs = race.inputs;

  // 入力
  for (let i = 0; i < 2; i++) {
    let inp = NO_INPUT;
    if (!frozen && carts[i].fin === null) {
      if (race.pads[i]) inp = race.landscape ? race.pads[i].input() : NO_INPUT;
      else if (i === race.aiSeat) inp = race.ai.tick(carts[i], course, pre[1 - i]);
    }
    inputs[i] = inp;
  }

  // 通信: 相手のゴースト（外挿）
  let ghostRaw = null;
  if (mode === "net") {
    const o = race.opp;
    const oi = 1 - race.seat;
    if (o.last && race.oppFinMs === undefined) {
      const age = race.clock - o.recvClock + o.oneWayS;
      ghostRaw = ghostAt(o.last, age, course);
      o.raw = ghostRaw;
      o.view = smoothGhost(o.view, ghostRaw, DT);
    } else if (o.view) {
      o.raw = null;
    }
    if (o.view) {
      const t = carts[oi];
      t.s = o.view.s;
      t.d = o.view.d;
      t.psi = o.view.psi;
      t.v = o.view.v;
    }
  }

  const simSeats = mode === "net" ? [race.seat] : [0, 1];
  for (const i of simSeats) {
    const c = carts[i];
    if (c.fin !== null || frozen) {
      // ゴール後・結果待ちは、押さずに惰性で止まる（ぶつからない）
      step(c, course, NO_INPUT, null);
      c.v *= 0.97;
      continue;
    }
    let opp = null;
    if (mode === "net") opp = ghostRaw;
    else if (carts[1 - i].fin === null) opp = pre[1 - i];
    step(c, course, inputs[i], opp);
    const h = hitWorld(c, course);
    if (h & HIT_STALL) emit(race, "stall", { seat: i });
    if (h & HIT_WALL) emit(race, "wall", { seat: i });
    finishCheck(race, i, s0[i]);
  }

  // 山車どうし（各自の山車にだけ適用）
  if (!frozen) {
    if (mode === "net") {
      const c = carts[race.seat];
      if (ghostRaw && c.fin === null) {
        const info = bumpSelf(c, ghostRaw, course);
        if (info) {
          race.outbox.push({ kind: "hit", info });
          race.stats.bumpsSent++;
          emit(race, "bump", { seat: race.seat });
        }
      }
    } else {
      const post = [mkSnap(carts[0]), mkSnap(carts[1])];
      for (let i = 0; i < 2; i++) {
        const c = carts[i];
        if (c.fin !== null || carts[1 - i].fin !== null) continue;
        if (bumpSelf(c, post[1 - i], course)) emit(race, "bump", { seat: i });
      }
    }
  }

  // 通信: 自分の状態を 15Hz で
  if (mode === "net" && !frozen) {
    const c = carts[race.seat];
    if (c.fin === null && n % 4 === 0) race.outbox.push({ kind: "st", st: encodeState(c, inputs[race.seat].u, inputs[race.seat].p, n) });
  }

  race.tick++;
  const tNow = race.tick * DT;
  decideFinals(race, tNow);
}

/** ゴールできなかった側の決め方（§2.1, §6.7）と、結果の確定。 */
function decideFinals(race, tNow) {
  if (race.phase !== "run") return;
  const ms = tNow * 1000;
  if (race.mode === "net") {
    const i = race.seat;
    if (!race.finKnown[i]) {
      const oppT = race.oppFinMs;
      const dnf = ms >= CAP_S * 1000 || (typeof oppT === "number" && ms >= oppT + DNF_WAIT_S * 1000);
      if (dnf) {
        race.finKnown[i] = true;
        race.fin[i] = null;
        race.outbox.push({ kind: "fin", tMs: null });
      }
    }
    return; // 結果はセッションの result で決まる
  }
  for (let i = 0; i < 2; i++) {
    if (race.finKnown[i]) continue;
    const other = race.fin[1 - i];
    if (ms >= CAP_S * 1000 || (race.finKnown[1 - i] && typeof other === "number" && ms >= other + DNF_WAIT_S * 1000) || (race.finKnown[1 - i] && other === null && ms >= CAP_S * 1000)) {
      race.finKnown[i] = true;
      race.fin[i] = null;
    }
  }
  if (race.finKnown[0] && race.finKnown[1]) {
    race.result = { tHost: race.fin[0], tGuest: race.fin[1], winner: adjudicate(race.fin[0], race.fin[1]) };
    race.finishAt = race.clock;
    setPhase(race, "finish");
    emit(race, "result", {});
  }
}

/** 時間を dt 秒進める。events はポインタ列（論理座標）。ティックは 60Hz 固定で、遅れたぶんは続けて進める。 */
export function raceTick(race, events, dt) {
  if (race.phase === "aborted" || race.phase === "result") {
    if (race.phase === "result") race.clock += dt;
    return race;
  }
  if (race.landscape) routeEvents(race.pads, events);
  race.clock += dt;
  // 局面
  if (race.phase === "intro" || race.phase === "count") {
    if (race.runStart !== null) {
      const toGo = race.runStart - race.clock;
      if (toGo <= T_COUNT) setPhase(race, "count");
      const b = toGo <= 1e-9 ? 0 : Math.ceil(toGo - 1e-9);
      if (race.phase === "count" && b !== race.beat && b <= 3) {
        race.beat = b;
        emit(race, "beat", { n: b });
      }
      if (toGo <= 1e-9) {
        setPhase(race, "run");
        if (race.beat !== 0) {
          race.beat = 0;
          emit(race, "beat", { n: 0 });
        }
      }
    }
  }
  if (race.phase === "run" || race.phase === "finish") {
    const target = Math.floor((race.clock - race.runStart) * 60 + 1e-6);
    let guard = 0;
    while (race.tick < target && (race.phase === "run" || race.phase === "finish") && guard++ < 6000) runOneTick(race);
    if (race.tick < target && guard >= 6000) race.tick = target; // 極端な遅れは追いつく（物理は止まっていた）
  }
  if (race.phase === "finish" && race.finishAt !== null && race.clock - race.finishAt >= T_FINISH) setPhase(race, "result");
  return race;
}

/** 走りの経過（秒）。表示用。 */
export function elapsed(race) {
  return race.tick * DT;
}
