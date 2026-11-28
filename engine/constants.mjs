/** 山車押しの定数。調整してよいのは K の表（DESIGN.md §2.5）だけ。ボットの数字は tests/bots.mjs 側で、ここでは動かさない。 */

export const VIEW_W = 844;
export const VIEW_H = 390;
export const DT = 1 / 60;
export const BUILD_ID = "dashi-oshi-1";
export const APP_NAME = "dashi-oshi";

/** §2.5 の定数表（範囲は DESIGN.md を参照）。テストと調整用に書き換えられる素のオブジェクト。 */
export const K = {
  A: 6.0, // 加速 5.6–6.4
  drag: 0.55, // 固定
  omega0: 1.1, // 向きを変える力 0.9–1.3
  omegaCut: 0.7, // 深く押すと落ちる割合 0.6–0.8
  stallStun: 1.1, // 屋台のひるみ 1.0–1.8 秒（Q4 の回帰が 3〜4 秒に入るよう 1.4 から下げた）
  stallV: 0.05, // 屋台の速さ倍率 0.05–0.15
  wallStun: 0.7, // 壁のひるみ 0.4–1.0 秒
  wallV: 0.35, // 壁の速さ倍率
  draft: 1.7, // 後ろづき 1.0–2.0（1.0/1.4/1.7/2.0 を各 1000 走で測り、差は誤差の中。1.7 に決定）
  scaleL: 1.08, // 通りの長さの倍率 1.00–1.15
  // 固定の定数
  psiMax: 0.5,
  kPsi: 6,
  pTau: 0.12,
  draftNear: 4, // これより近いと働かない
  draftFar: 15,
  draftLat: 2.4,
  draftCap: 2.0, // 相手の速さ + この値 を超えるまで
  bumpV: 0.88,
  bumpCd: 0.45,
  hitCd: 0.5,
  wallScrape: 3, // 壁にこすりつく間の、1ティックあたりの速さの減り（× dt）
};

export const R_CART = 1.1; // 山車の半径（m）
export const R_STALL = 1.3; // 屋台の半径（m）
export const HALF_W = 8.0; // 通りの半幅（m）
export const WALL_LIM = HALF_W - R_CART; // 走れる範囲 |d| ≤ 6.9
export const CAR_LEN = 3.0; // 車体 1 台分（m）
export const BUMP_DIST = 2 * R_CART * 0.98; // 山車どうしの接触距離（m）
export const START_D = 2.5; // スタートの横位置 ±
export const V_MAX = 10.9; // p̄=1 の最高速（m/s）

export const SCALE = 7; // 縮尺 wu / m
export const CART_Y = 206; // 自分の山車の画面の y
export const AHEAD_M = 23;

/** 時刻表（秒） */
export const T_INTRO = 2.0;
export const T_COUNT = 3.0;
export const T_FINISH = 2.5;
export const TIE_MS = 40;
export const DNF_WAIT_S = 15.0;
export const CAP_S = 100;

/** パッド（半分の画面の左端 x0 からの相対）。DESIGN.md §3 */
export const PAD = { cx: 209, hw: 166, yBot: 380, hh: 150, catchY: 200, dead: 0.05, margin: 12 };
export const HALF_W_VIEW = 418; // 半分の画面の幅（分割・左手用）
export const RIGHT_X0 = 426; // 右半分の左端

export const LEVEL_IDS = ["novice", "mid", "skilled"];

export const STORAGE_MUTED = "dashi-oshi:muted";
export const STORAGE_AI_LEVEL = "dashi-oshi:ai-level";
export const STORAGE_LEFTY = "dashi-oshi:lefty";
export const STORAGE_SOLO_PREFIX = "dashi-oshi:solo:";
export const STORAGE_HINT = "dashi-oshi:hint-seen";

export const courseSeedFor = (y, m, d) => `dashi-oshi:${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
export const testSeed = (n) => `dashi-oshi:test-${String(n).padStart(4, "0")}`;
