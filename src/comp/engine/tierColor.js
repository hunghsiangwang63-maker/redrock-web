/** 小蜘蛛人分數檔位的顏色：依該路線檔位由低到高——低＝藍、中＝綠、高＝紅；兩檔用低／高；找不到檔位（舊資料）用綠。 */
export const TIER_COLORS = { low: '#4E8EF7', mid: '#2D7D46', high: '#C0392B' };
export function tierColor(tiers, score) {
  const t = [...(tiers || [])].sort((a, b) => a - b); const i = t.indexOf(score);
  if (i < 0 || t.length < 2) return t.length === 1 && i === 0 ? TIER_COLORS.high : TIER_COLORS.mid;
  if (t.length === 2) return i === 0 ? TIER_COLORS.low : TIER_COLORS.high;
  return [TIER_COLORS.low, TIER_COLORS.mid, TIER_COLORS.high][Math.min(i, 2)];
}
