/** 通信の試合を、セッション（契約: DESIGN.md §13 の createRaceSession）のイベントだけで配線する。描画も DOM も知らない。 */
import { createRace, raceNetGo, raceNetGhost, raceNetHit, raceNetOppFin, raceNetResult, raceAbort, raceSetLost, raceSetOneWay } from "./race.mjs";

/**
 * @param {object} o
 * @param {object} o.session createRaceSession() の戻り値（または tests/fake-session.mjs）
 * @param {"host"|"guest"} o.role
 * @param {()=>number} [o.now] セッションと同じ時計（ms）。go の時刻を、いまからの秒数に直すのに使う
 * @param {boolean} [o.lefty]
 * @param {(race:object)=>void} o.onMatch start を受けて、競走ができた
 * @param {(e:{type:string,[k:string]:any})=>void} [o.onInfo] lost / resumed / abort / rematch の通知
 */
export function bindRaceSession({ session, role, now = () => Date.now(), lefty = false, onMatch, onInfo = () => {} }) {
  const g = { race: null, session, role, lost: false, pending: null };
  const pump = () => {
    const r = g.race;
    if (!r) return;
    if (typeof session.oneWayEstimateMs === "function") raceSetOneWay(r, session.oneWayEstimateMs() / 1000);
    while (r.outbox.length) {
      const o = r.outbox.shift();
      if (o.kind === "st") session.sendState(o.st);
      else if (o.kind === "hit") session.sendHit(o.info);
      else if (o.kind === "fin") session.finish(o.tMs);
    }
  };
  g.pump = pump;
  session.on("start", ({ matchId, course, seat }) => {
    g.race = createRace({ mode: "net", seed: course, seat, role, lefty });
    g.race.matchId = matchId;
    onMatch(g.race);
    if (g.pending !== null) {
      raceNetGo(g.race, g.pending);
      g.pending = null;
    }
  });
  session.on("go", ({ atLocalMs }) => {
    const inSec = (atLocalMs - now()) / 1000;
    if (g.race) raceNetGo(g.race, inSec);
    else g.pending = inSec;
  });
  session.on("ghost", ({ state, recvAtLocalMs }) => {
    if (!g.race) return;
    const ago = Number.isFinite(recvAtLocalMs) ? Math.max(0, (now() - recvAtLocalMs) / 1000) : 0;
    raceNetGhost(g.race, state, ago);
  });
  session.on("hit", (msg) => {
    if (g.race) raceNetHit(g.race, msg);
  });
  session.on("oppFin", ({ tMs }) => {
    if (g.race) raceNetOppFin(g.race, tMs);
  });
  session.on("result", (r) => {
    if (g.race) raceNetResult(g.race, r);
    onInfo({ type: "result", ...r });
  });
  session.on("abort", ({ reason }) => {
    if (g.race) raceAbort(g.race, reason);
    onInfo({ type: "abort", reason });
  });
  session.on("lost", ({ sinceMs } = {}) => {
    g.lost = true;
    if (g.race) raceSetLost(g.race, true);
    onInfo({ type: "lost", sinceMs });
  });
  session.on("resumed", () => {
    g.lost = false;
    if (g.race) raceSetLost(g.race, false);
    onInfo({ type: "resumed" });
  });
  session.on("rematch", () => onInfo({ type: "rematch" }));
  return g;
}
