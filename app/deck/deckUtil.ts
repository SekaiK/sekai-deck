// 덱 편성 화면들이 함께 쓰는 작은 계산·표시 함수
import type { ResultDeck } from "@/lib/recommendCore";

/** 실효 스킬(실스업): 리더 스킬 효과 + 나머지 4명 스킬 효과 합 × 0.2 (덱의 첫 카드가 리더) */
export function effectiveSkill(deck: Pick<ResultDeck, "cards">) {
  const [leader, ...rest] = deck.cards;
  if (!leader) return 0;
  return leader.skillScoreUp + rest.reduce((sum, c) => sum + c.skillScoreUp, 0) * 0.2;
}

/** 256.0 → "256", 255.6 → "255.6" */
export const fmtSkill = (n: number) => n.toFixed(1).replace(/\.0$/, "");

/** 12345.6 → "12,346" */
export const fmtInt = (n: number) => Math.round(n).toLocaleString();
