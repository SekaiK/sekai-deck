// 블룸 페스티벌 카드 스킬 계산 보정 (계산 라이브러리 sekai-calculator의 두 군데를 게임과 같게 바꿔 둠)
//
// 1) "다른 유닛 1종류마다 +30%(최대 2종류)" 스킬 (버추얼 싱어 블페 카드의 각성 전 스킬)
//    라이브러리는 추가분을 계산한 뒤 기본값으로 다시 잘라 버려서 추가분이 전혀 반영되지 않았다.
//    또 덱의 유닛 수를 셀 때 속성 수까지 섞어 세고 있었다. → 추가분을 넣고, 자신과 다른 유닛 종류만 센다.
// 2) "무작위로 고른 다른 멤버 1명 스킬의 50%를 더함" 스킬 (나머지 블페 카드의 각성 전 스킬)
//    라이브러리는 항상 다른 멤버 중 스킬이 가장 높은 카드를 고른다고 계산했다.
//    실제로는 무작위라서 다른 4명 각각을 골랐을 때 값의 평균(기대값)으로 계산한다.
//
// 특훈한 블페 카드는 각성 전·후 스킬 중 그 덱에서 더 높은 쪽을 쓴다 (라이브러리 동작 그대로).
import { CardSkillCalculator, DeckCalculator } from "sekai-calculator";

/* eslint-disable @typescript-eslint/no-explicit-any */
type SkillPrepare = {
  scoreUpFixed: number;
  scoreUpToReference: number;
  scoreUpReference?: { base: number; rate: number; max: number };
  lifeRecovery: number;
};

(function patchBloomSkills() {
  const skillCalc = CardSkillCalculator as any;
  const deckCalc = DeckCalculator as any;
  if (skillCalc.__krSkillPatched) return;
  skillCalc.__krSkillPatched = true;

  // ---- 1) 다른 유닛 수 스킬의 추가분 ----
  const origUpdate = skillCalc.updateSkillDetailMap;
  skillCalc.updateSkillDetailMap = function (skillMap: any, detail: any, maxScoreUpBasic: number, scoreUpLimit: number) {
    // 다른 유닛 수 부분만 따로 처리하고, 나머지(같은 유닛·참조 스킬)는 라이브러리에 맡김
    const diff: Map<number, number> | undefined = detail.scoreUpDifferentUnit;
    origUpdate.call(this, skillMap, { ...detail, scoreUpDifferentUnit: undefined }, maxScoreUpBasic, scoreUpLimit);
    if (!diff) return;
    const self: number = skillCalc.getScoreUpSelfFixed(detail);
    for (const [unitCount, value] of diff) {
      const current = Math.min(self + value, scoreUpLimit);
      if (current > maxScoreUpBasic) {
        skillMap.setDiffUnitSkill(unitCount, { scoreUpFixed: current, scoreUpToReference: current, lifeRecovery: detail.lifeRecovery });
      }
    }
  };

  // ---- 1)·2) 덱에서 카드별 스킬 값 다시 계산 ----
  const origDeck = deckCalc.getDeckDetailByCards;
  deckCalc.getDeckDetailByCards = function (cardDetails: any[], ...rest: unknown[]) {
    const detail = origDeck.call(this, cardDetails, ...rest);
    // 유닛별 카드 수 (같은 유닛 스킬용, 라이브러리와 같은 방식)
    const unitCount = new Map<string, number>();
    for (const cd of cardDetails) for (const u of cd.units as string[]) unitCount.set(u, (unitCount.get(u) ?? 0) + 1);
    // 카드의 유닛: 서포트 유닛이 있으면 그 유닛, 없으면 캐릭터 유닛 (units[0])
    const mainUnit = (cd: any): string => cd.units[0];

    const prepares: SkillPrepare[] = cardDetails.map((cd) => {
      const others = new Set(cardDetails.filter((o) => o !== cd).map(mainUnit));
      others.delete(mainUnit(cd));
      const start: SkillPrepare = cd.skill.getSkill("diff", others.size);
      return (cd.units as string[]).reduce((best: SkillPrepare, unit) => {
        const cur: SkillPrepare = cd.skill.getSkill(unit, unitCount.get(unit) ?? 1);
        return cur.scoreUpFixed > best.scoreUpFixed ? cur : best;
      }, start);
    });

    prepares.forEach((p, i) => {
      let scoreUp = p.scoreUpFixed;
      const ref = p.scoreUpReference;
      if (ref) {
        const others = prepares.filter((_, j) => j !== i);
        if (others.length > 0) {
          const expected =
            others.reduce((sum, o) => sum + Math.min(ref.base + Math.floor((o.scoreUpToReference * ref.rate) / 100), ref.max), 0) /
            others.length;
          scoreUp = Math.max(scoreUp, expected);
        }
      }
      const card = detail.cards[i];
      if (card) card.skill = { ...card.skill, scoreUp, lifeRecovery: p.lifeRecovery };
    });
    return detail;
  };
})();
