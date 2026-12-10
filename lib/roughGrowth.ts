// 내실 "대충 채우기": 얼마나 했는지 하나만 고르면 각 항목을 그 서버 최대치의 일정 비율로 채운다.
// 숫자를 직접 적지 않고 게임 데이터의 최대값을 기준으로 계산해서, 한섭·일섭 모두 맞고 최대치가 올라가도 그대로 쓸 수 있다.
// 이미 입력한 칸은 건드리지 않고 빈칸만 채운다. 마이세카이 인형 보너스는 사람마다 차이가 커서 채우지 않는다.
import type { GrowthMaster } from "./growth";
import type { Character, Unit } from "./master";
import type { Growth } from "./presets";

export type RoughLevel = "new" | "some" | "long" | "max";

export const ROUGH_LEVELS: { id: RoughLevel; label: string; desc: string }[] = [
  { id: "new", label: "막 시작했어요", desc: "3개월쯤" },
  { id: "some", label: "좀 했어요", desc: "반년~1년" },
  { id: "long", label: "오래 했어요", desc: "1~2년" },
  { id: "max", label: "거의 다 올렸어요", desc: "최대치" },
];

interface Tier {
  /**
   * 캐릭터 랭크: 보너스가 더 오르지 않는 랭크(한섭 기준 50, +5%) 대비 비율.
   * 그 위로는 랭크가 올라도 종합력이 같아서, 최대 랭크(175) 기준으로 잡으면 거의 모두 보너스 최대가 돼 버림.
   * 1(=100%)이면 그 서버 최대 랭크로 채움
   */
  rank: number;
  /** 에어리어 아이템: 최대 레벨 대비 비율 */
  area: number;
  /** 마이세카이 게이트: 최대 레벨 대비 비율 */
  gate: number;
  /** 종합력 보너스 칭호: 가진 칭호 비율이자, 단계가 있는 칭호의 단계 비율 */
  honor: number;
}

const TIERS: Record<RoughLevel, Tier> = {
  new: { rank: 0.3, area: 0.2, gate: 0.05, honor: 0 },
  some: { rank: 0.6, area: 0.5, gate: 0.3, honor: 0.4 },
  long: { rank: 0.9, area: 0.8, gate: 0.6, honor: 0.7 },
  max: { rank: 1, area: 1, gate: 1, honor: 1 },
};
const ORDER: RoughLevel[] = ["new", "some", "long", "max"];
/** 가장 많이 키운 유닛은 한 단계 높게 */
const boosted = (level: RoughLevel) => ORDER[Math.min(ORDER.length - 1, ORDER.indexOf(level) + 1)];

const levelOf = (max: number, ratio: number) => (max <= 0 ? 0 : Math.max(1, Math.min(max, Math.round(max * ratio))));

export interface RoughResult {
  /** 새로 채울 캐릭터 랭크 */
  ranks: Record<number, number>;
  /** 새로 채울 내실 값 (빈칸이던 것만) */
  areaItems: Record<number, number>;
  gates: Record<number, number>;
  honors: Record<number, number>;
}

export const roughCount = (r: RoughResult) => ({
  ranks: Object.keys(r.ranks).length,
  areaItems: Object.keys(r.areaItems).length,
  gates: Object.keys(r.gates).length,
  honors: Object.keys(r.honors).length,
});

/** 빈칸에 넣을 값 계산 (이미 있는 값은 결과에 넣지 않음) */
export function roughFill(
  master: GrowthMaster,
  characters: Character[],
  current: { ranks: Record<number, number>; growth: Growth },
  level: RoughLevel,
  favoriteUnit: Unit | null,
): RoughResult {
  const tierFor = (unit: Unit | undefined) => TIERS[favoriteUnit && unit === favoriteUnit ? boosted(level) : level];
  const unitOfChar = new Map(characters.map((c) => [c.id, c.unit]));
  const out: RoughResult = { ranks: {}, areaItems: {}, gates: {}, honors: {} };

  // 캐릭터 랭크 보너스가 최대가 되는 첫 랭크 (그 위로는 보너스가 같음)
  const rates = master.characterRankRates;
  const maxRate = Math.max(0, ...rates.filter((v) => v !== undefined));
  const rankCap = Math.max(1, rates.findIndex((v) => v === maxRate));
  for (const c of characters) {
    if (current.ranks[c.id] !== undefined) continue;
    const ratio = tierFor(c.unit).rank;
    out.ranks[c.id] = ratio >= 1 ? master.maxCharacterRank : levelOf(rankCap, ratio);
  }

  for (const it of master.areaItems) {
    if ((current.growth.areaItems[it.id] ?? 0) > 0) continue;
    // 캐릭터 아이템은 그 캐릭터의 유닛, 유닛 아이템은 그 유닛 기준. 속성 아이템은 유닛과 상관없음
    const unit = it.group === "character" && it.characterId ? unitOfChar.get(it.characterId) : it.unit;
    const lv = levelOf(it.maxLevel, tierFor(it.group === "attr" ? undefined : unit).area);
    if (lv > 0) out.areaItems[it.id] = lv;
  }

  for (const g of master.gates) {
    if ((current.growth.gates[g.id] ?? 0) > 0) continue;
    const lv = levelOf(g.maxLevel, tierFor(g.unit).gate);
    if (lv > 0) out.gates[g.id] = lv;
  }

  // 칭호: 대부분 단계가 하나뿐이라, 목록 앞쪽(게임 순서상 먼저 나오는 칭호)부터 비율만큼 가졌다고 봄.
  // 단계가 여러 개인 칭호는 단계도 같은 비율로. 칭호 보너스는 종합력에서 차지하는 몫이 아주 작아서 대략이면 충분
  const ratio = TIERS[level].honor;
  const owned = Math.round(master.honors.length * ratio);
  master.honors.slice(0, owned).forEach((h) => {
    if ((current.growth.honors[h.id] ?? 0) > 0 || h.levels.length === 0) return;
    const idx = Math.max(0, Math.round(h.levels.length * ratio) - 1);
    out.honors[h.id] = h.levels[idx].level;
  });
  return out;
}
