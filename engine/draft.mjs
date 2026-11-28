/** 後ろづき（DESIGN.md §2.6）: 前の山車の真後ろだと押しが軽い。自分側にだけ効く。 */
import { K } from "./constants.mjs";

/** 加速にかかる倍率（1 = 働かない）。opp は { s, d, v } を持つ相手（なければ null）。 */
export function draftFactor(me, opp) {
  if (!opp || !(K.draft > 0)) return 1;
  const gap = opp.s - me.s;
  if (gap <= K.draftNear || gap >= K.draftFar) return 1;
  if (Math.abs(opp.d - me.d) >= K.draftLat) return 1;
  if (me.v >= opp.v + K.draftCap) return 1;
  return 1 + K.draft * (1 - (gap - K.draftNear) / (K.draftFar - K.draftNear));
}
