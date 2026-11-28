// 本物の輸送路: Trystero（公開 Nostr リレーで握手 → WebRTC の P2P）。Trystero を知っているのはこのファイルだけ。
//
// Trystero 0.27.0（npm の `trystero` は `@trystero-p2p/nostr` を再公開しているだけ）。
// 読み込みは「あいてとつなぐ」を選んだときの動的 import だけ。URL はバージョンを固定した jsDelivr の ESM バンドル:
//   https://cdn.jsdelivr.net/npm/trystero@0.27.0/+esm
// （同梱せず CDN 固定にした理由は net/README.md を参照。読み込みに失敗したら connect が reject し、
//  onError({ code: "unavailable" }) が出る。ひとり用・同じ端末には影響しない。）
//
// 使う API は joinRoom / room.makeAction / room.onPeerJoin / room.onPeerLeave / room.onError / room.leave だけ。
// 送るのは文字列だけ（session が JSON にする）。

import { APP_ID } from "./codes.mjs";

export const TRYSTERO_VERSION = "0.27.0";
export const TRYSTERO_URL = `https://cdn.jsdelivr.net/npm/trystero@${TRYSTERO_VERSION}/+esm`;
const ACTION = "do"; // 名前空間（短く）

const defaultImporter = (u) => import(/* @vite-ignore */ u);
const shared = new Map(); // 既定の importer のときだけ、ページ全体で1回読む（url → Promise）
function loadModule(url, importer, own) {
  const cache = importer === defaultImporter ? shared : own;
  if (!cache.has(url)) {
    const p = Promise.resolve().then(() => importer(url));
    p.catch(() => { if (cache.get(url) === p) cache.delete(url); }); // 失敗は覚えない（もう一度試せる）
    cache.set(url, p);
  }
  return cache.get(url);
}

/**
 * opts: {
 *   appId: "sshim19/dashi-oshi", url: TRYSTERO_URL, importer: (url) => import(url),
 *   relayUrls: undefined | string[]    // 省略すると Trystero の既定（appId から決まる同じ5本）
 *   onRoomError: undefined | (err) => void   // 診断用: Trystero が出すエラーをそのまま受け取る（N11 の記録に使う）
 *   rejoinMs: 5000                     // 相手が退室したまま戻らないとき、部屋に入り直すまでの時間
 *   closeDelayMs: 400                  // close() の前に bye を流し切る待ち
 * }
 */
export function createTrysteroTransport(opts = {}) {
  const appId = opts.appId ?? APP_ID;
  const url = opts.url ?? TRYSTERO_URL;
  const importer = opts.importer ?? defaultImporter;
  const ownCache = new Map();
  const rejoinMs = opts.rejoinMs ?? 5000;
  const closeDelayMs = opts.closeDelayMs ?? 400;

  const h = { message: [], join: [], leave: [], error: [] };
  const fire = (list, ...args) => { for (const fn of [...list]) { try { fn(...args); } catch { /* 購読側の失敗は無視 */ } } };

  let mod = null;
  let params = null;
  let room = null;
  let action = null;
  let closed = false;
  let rejoinTimer = null;
  const peers = new Set();

  function join() {
    const cfg = { appId, password: params.password, maxUsers: params.maxUsers ?? 2, identity: "none" };
    if (opts.relayUrls) cfg.relayConfig = { urls: opts.relayUrls };
    const r = mod.joinRoom(cfg, params.room);
    const act = r.makeAction(ACTION);
    room = r; action = act;
    act.onMessage((data, ctx) => {
      if (r !== room || typeof data !== "string") return;
      fire(h.message, data, ctx && ctx.peerId);
    });
    r.onPeerJoin((ctx) => {
      if (r !== room) return;
      clearTimeout(rejoinTimer);
      peers.add(ctx.peerId);
      fire(h.join, ctx.peerId);
    });
    r.onPeerLeave((ctx) => {
      if (r !== room) return;
      peers.delete(ctx.peerId);
      fire(h.leave, ctx.peerId);
      scheduleRejoin();
    });
    r.onError((err) => {
      if (r !== room || !err) return;
      if (opts.onRoomError) { try { opts.onRoomError(err); } catch { /* 無視 */ } }
      if (err.code === "room-full") fire(h.error, { code: "room-full" });
      // relay-failed / peer-connect-failed などは、握手の再試行に任せる（session の T_JOIN / T_RESUME が見張る）
    });
  }

  function scheduleRejoin() {
    clearTimeout(rejoinTimer);
    if (closed || peers.size > 0 || !rejoinMs) return;
    rejoinTimer = setTimeout(() => {
      if (closed || peers.size > 0) return;
      const old = room;
      room = null; action = null;
      Promise.resolve(old && old.leave()).catch(() => {}).then(() => {
        if (!closed) { try { join(); } catch { /* 次の退室で再試行 */ } }
      });
    }, rejoinMs);
  }

  return {
    async connect(p) {
      params = { room: p.room, password: p.password, maxUsers: p.maxUsers };
      try {
        mod = await loadModule(url, importer, ownCache);
        if (!mod || typeof mod.joinRoom !== "function") throw new Error("joinRoom not found");
      } catch (e) {
        fire(h.error, { code: "unavailable", cause: e });
        throw e;
      }
      if (closed) return;
      join();
    },
    send(str) {
      if (!action || closed || peers.size === 0) return;
      try {
        const p = action.send(str);
        if (p && p.catch) p.catch(() => {});
      } catch { /* 送れないときは握りつぶす（再接続の sync で取り戻す） */ }
    },
    onMessage(fn) { h.message.push(fn); },
    onPeerJoin(fn) { h.join.push(fn); },
    onPeerLeave(fn) { h.leave.push(fn); },
    onError(fn) { h.error.push(fn); },
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(rejoinTimer);
      const r = room;
      room = null; action = null;
      if (r) setTimeout(() => { Promise.resolve(r.leave()).catch(() => {}); }, closeDelayMs);
    },
    get peerCount() { return peers.size; },
  };
}
