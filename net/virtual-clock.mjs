// 仮想時計。session / transport-mock が共通で使う { now, setTimer, clearTimer } の形。
// テストは advance(ms) で時間を進める。実時間は使わない。

export function createVirtualClock(start = 0) {
  let t = start;
  let seq = 0;
  const timers = new Map(); // id → { at, seq, fn }

  function nextDue(limit) {
    let best = null;
    for (const [id, tm] of timers) {
      if (tm.at > limit) continue;
      if (!best || tm.at < best.tm.at || (tm.at === best.tm.at && tm.seq < best.tm.seq)) best = { id, tm };
    }
    return best;
  }

  const clock = {
    now: () => t,
    setTimer(fn, ms) {
      const id = ++seq;
      timers.set(id, { at: t + Math.max(0, Math.round(ms)), seq: id, fn });
      return id;
    },
    clearTimer(id) { timers.delete(id); },
    /** 指定ミリ秒ぶん進める。途中で仕掛けられたタイマーも順に実行する。 */
    advance(ms) {
      const target = t + ms;
      for (;;) {
        const due = nextDue(target);
        if (!due) break;
        timers.delete(due.id);
        if (due.tm.at > t) t = due.tm.at;
        due.tm.fn();
      }
      t = target;
    },
    /** cond() が真になるか、maxMs 経つまで、次のタイマーへ順に進める。 */
    runUntil(cond, maxMs = 600000) {
      const limit = t + maxMs;
      while (!cond()) {
        const due = nextDue(limit);
        if (!due) { t = limit; return cond(); }
        timers.delete(due.id);
        if (due.tm.at > t) t = due.tm.at;
        due.tm.fn();
      }
      return true;
    },
    pending: () => timers.size,
  };
  return clock;
}

/** 実時間用（本番）。 */
export const realClock = {
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id) => clearTimeout(id),
};
