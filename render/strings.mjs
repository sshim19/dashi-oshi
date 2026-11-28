/** プレイヤーに見せる文言（DESIGN.md §14）。画面の文字はここだけに置く。tests/copy.test.mjs が禁止語を走査する。 */

const fmt1 = (ms) => (ms / 1000).toFixed(1);

export const S = {
  title: "山車押し",
  lead: "祭りの通りで山車を押して、先に鳥居をくぐった方が勝ちです。",
  btnSolo: "ひとりで",
  btnSplit: "ふたりで（同じ端末）",
  btnNet: "相手とつなぐ",
  titleNote: "1回およそ70秒。曲がり角は3つ、屋台の群れを抜けます。",
  btnHow: "遊び方",
  btnBack: "もどる",
  lefty: "左手で押す",

  howTitle: "遊び方",
  how: [
    "画面の下の自分の側を、親指で押したままにします。離すと山車は止まっていきます。",
    "指を左に寄せると山車は左へ、右に寄せると右へ進みます。真ん中ならまっすぐです。",
    "指を上へずらすほど強く押せて、速くなります。ただし、そのぶん曲がりにくくなります。",
    "曲がり角や屋台の前では、指を少し下へ戻してゆるめましょう。",
    "屋台や壁にぶつかると、ほとんど止まってしまい、立て直すのに時間がかかります。",
    "前の山車の真後ろにつくと、押しが軽くなって追いつけます。",
    "先にゴールの鳥居をくぐった方が勝ちです。",
  ],
  howGuide: ["押したまま", "左右に寄せる", "上げ下げ"],

  soloTitle: "相手の押し手を選んでください",
  levelLabel: { novice: "見習い", mid: "一人前", skilled: "名人" },
  levelNote: { novice: "ゆっくり押します", mid: "ふつうの速さです", skilled: "速くて正確です" },
  record: (w, l, d) => `これまで ${w}勝 ${l}敗 ${d}分`,
  bestTime: (label, ms) => `${label} 最速 ${fmt1(ms)}秒`,
  nextLevel: (label) => `次は${label}に挑戦しますか？`,
  yes: "はい",
  keep: "このまま",

  introTitle: (m, d) => `${m}月${d}日の通り`,
  introSub: "曲がり角は3つ。屋台の群れを抜けましょう。",
  versus: (label) => `相手は${label}の押し手`,
  versusSplit: "左と右、同時に押します",
  versusNet: "通信対戦です",
  waitStart: "相手を待っています…",
  count: ["どん！", "1", "2", "3"],
  hints: ["指を左右に寄せると曲がります", "上へずらすほど速くなります", "曲がり角では少しゆるめましょう"],
  gap: (m) => `相手まで${m}m`,
  gapBehind: (m) => `うしろ${m}m`,
  reconnecting: "つなぎ直し中",

  goal: "ゴール！",
  timeOf: (ms) => `${fmt1(ms)}秒`,
  waiting: "相手のゴールを待っています…",
  waitingSlow: "まもなく終わります",
  waitingStall: "通信が遅れています",
  dnf: "ゴールできませんでした",

  win: "あなたの勝ち",
  lose: "あなたの負け",
  draw: "引き分け",
  winLeft: "左の勝ち",
  winRight: "右の勝ち",
  drawNote: "ほとんど同時にゴールしました。",
  vsTimes: (a, b) => {
    const ra = Math.round(a / 100);
    const rb = Math.round(b / 100);
    if (ra === rb) return `${(a / 1000).toFixed(2)}秒 対 ${(b / 1000).toFixed(2)}秒（${(Math.abs(a - b) / 1000).toFixed(2)}秒差）`;
    return `${fmt1(a)}秒 対 ${fmt1(b)}秒（${(Math.abs(ra - rb) / 10).toFixed(1)}秒差）`;
  },
  hitCount: (n) => `ぶつかった回数：${n}回`,
  hitCountSplit: (l, r) => `ぶつかった回数：左 ${l}回 ／ 右 ${r}回`,
  again: "もう一度",
  rematchWaiting: "相手の返事を待っています…",
  quit: "やめる",
  shareX: "Xで共有",
  shareLine: "LINEで共有",
  shareText: (date, a, b, verdict) => (a === null ? `山車押し ${date} ${verdict}` : `山車押し ${date} ${fmt1(a)}秒 対 ${b === null ? "ゴールできず" : `${fmt1(b)}秒`} ${verdict}`),
  shareWin: "勝ち",
  shareLose: "負け",
  shareDraw: "引き分け",
  left: "左",
  right: "右",
  me: "あなた",
  opponent: "相手",
  pusher: "押し手",

  abortLeft: "相手がやめました。",
  abortLost: "相手との接続が切れました。勝ち負けは出しません。",
  abortTimeout: "相手の反応がありません。",
  abortDesync: "結果が食い違ったため、勝ち負けは出しません。",
  abortInvalid: "通信に問題があったため、中断しました。",
  abortVersion: "バージョンが合いません。ページを読み込み直してください。",
  abortRoomFull: "その合言葉の部屋は見つからないか、もう2人そろっています。",
  abortUnavailable: "この回線では通信が使えません。同じ端末で2人で遊ぶか、ひとりで遊べます。",
  abortSolo: "ひとりで走り直す",
  abortSoloFresh: "ひとりで遊ぶ",
  abortAgain: "もう一度つなぐ",
  abortSoloNote: "ひとりで走り直すと、相手は押し手に代わります。",
  noNet: "この回線では通信が使えません。同じ端末で2人で遊ぶか、ひとりで遊べます。",
  noNetSplit: "ふたりで（同じ端末）",
  noNetSolo: "ひとりで",

  portraitTitle: "横向きにしてください",
  portraitBody: "このゲームは横向きで遊びます。",

  mute: "消音",
  unmute: "音を出す",
  canvasLabel: "山車押しの画面です。画面の下を指で押して、山車を進めて遊びます。",
};

export function verdictText(mode, verdict) {
  if (verdict === "draw") return S.draw;
  if (mode === "split") return verdict === "left" ? S.winLeft : S.winRight;
  return verdict === "win" ? S.win : S.lose;
}

/** 画面に出うる全文言（関数の戻りも）。copy.test.mjs が走査する。 */
export function allStrings() {
  const out = [];
  const add = (v) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === "object") Object.values(v).forEach(add);
  };
  for (const [k, v] of Object.entries(S)) {
    if (typeof v !== "function") add(v);
  }
  out.push(S.record(3, 2, 1), S.bestTime(S.levelLabel.mid, 68400), S.nextLevel("名人"), S.introTitle(11, 28), S.versus("一人前"), S.gap(12), S.gapBehind(12));
  out.push(S.timeOf(68400), S.vsTimes(68400, 69100), S.vsTimes(68400, 68430), S.hitCount(2), S.hitCountSplit(1, 3));
  out.push(S.shareText("11月28日", 68400, 69100, S.shareWin), S.shareText("11月28日", 68400, null, S.shareWin), S.shareText("11月28日", null, null, S.shareDraw));
  return out;
}
