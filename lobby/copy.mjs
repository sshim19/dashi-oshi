// つなぐ画面の文言（DESIGN §14）。プレイヤーに見せる文字はここに集める。
// 画面に出さない語（内部用語）と、使ってはいけない語は tests/net/lobby-copy.test.mjs が走査して確かめる。

export const COPY = Object.freeze({
  title: "相手とつなぐ",
  makeRoom: "部屋をつくる",
  joinRoom: "部屋に入る",
  back: "もどる",

  hostHeading: "合言葉を伝えてください",
  codeLabel: "合言葉",
  qrLabel: "QRで入る",
  share: "URLを送る",
  copy: "URLをコピー",
  copied: "コピーしました",
  waiting: "相手を待っています…",

  joinHeading: "相手の合言葉を入れてください",
  enter: "入る",
  clear: "ぜんぶけす",
  undo: "1つけす",
  connecting: "つないでいます…",

  connected: "つながりました。まもなく始まります。",

  notConnected: "うまくつながりませんでした。回線によっては、離れた相手とはつながりにくいことがあります。同じWi-Fiにつなぐか、同じ端末で遊んでみてください。",
  roomMissing: "その合言葉の部屋は見つからないか、もう2人そろっています。",
  versionMismatch: "バージョンが合いません。ページを読み込み直してください。",
  unavailable: "この回線では通信が使えません。同じ端末で2人で遊ぶか、ひとりで遊べます。",
  retry: "もう一度",
  local: "ふたりで（同じ端末）",
  solo: "ひとりで",

  // 共有（navigator.share に渡す文）
  shareTitle: "山車押し",
  shareText: "祭りの通りで、山車押しの勝負をしましょう。",

  // 読み上げ
  ariaCode: "合言葉",
  ariaQr: "部屋に入るためのQRコード",
  ariaSlot: "文字",
});

/** 中断・失敗の理由 → 見せる文言とボタン。 */
export function failureFor(reason, { role, peerSeen }) {
  switch (reason) {
    case "room-full":
      return { message: COPY.roomMissing, actions: ["retry", "local", "solo"] };
    case "version":
      return { message: COPY.versionMismatch, actions: ["local", "solo"] };
    case "unavailable":
      return { message: COPY.unavailable, actions: ["local", "solo"] };
    case "timeout":
      // 合言葉を入れた側で、一度も相手が見えなかったときは、合言葉違いの可能性が高い
      if (role === "guest" && !peerSeen) return { message: COPY.roomMissing, actions: ["retry", "local", "solo"] };
      return { message: COPY.notConnected, actions: ["retry", "local", "solo"] };
    default:
      return { message: COPY.notConnected, actions: ["retry", "local", "solo"] };
  }
}

export const ACTION_LABEL = Object.freeze({ retry: COPY.retry, local: COPY.local, solo: COPY.solo });

/**
 * 中断のときの文言（DESIGN §14「中断」）。走りの最中・あとの画面（play.mjs）が使う。
 * reason は session の abort の理由。ボタンは固定: ひとりで走り直す / もう一度つなぐ / やめる。
 */
export const ABORT_COPY = Object.freeze({
  lost: "相手との接続が切れました。勝ち負けは出しません。",
  left: "相手がやめました。",
  timeout: "相手の反応がありません。",
  desync: "結果が食い違ったため、勝ち負けは出しません。",
  invalid: "通信に問題があったため、中断しました。",
  version: "バージョンが合いません。ページを読み込み直してください。",
  note: "ひとりで走り直すと、相手は押し手に代わります。",
  soloAgain: "ひとりで走り直す",
  soloFresh: "ひとりで遊ぶ",
  reconnect: "もう一度つなぐ",
  quit: "やめる",
  // 走り中・ゴール後の表示
  reconnecting: "つなぎ直し中",
  waitingFinish: "相手のゴールを待っています…",
  waitingFinishLong: "まもなく終わります",
  waitingSlow: "通信が遅れています",
});

export function abortMessage(reason) {
  switch (reason) {
    case "left": return ABORT_COPY.left;
    case "desync": return ABORT_COPY.desync;
    case "version": return ABORT_COPY.version;
    case "invalid": return ABORT_COPY.invalid;
    case "timeout":
    default: return ABORT_COPY.timeout;
  }
}
