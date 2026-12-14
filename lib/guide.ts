// 목표 덱 가이드라인: 헬퍼 덱(실효 스킬을 높이는 덱)과 앵콜 덱(속성별로 종합력이 가장 높은 덱)을 짜는 길잡이.
//  1. 보유 카드로 실효 스킬과 종합력이 서로 다른 덱을 여러 개 찾아 "더 좋은 덱이 없는 덱"(파레토 덱)만 남긴다.
//     (실효 스킬이 같거나 높으면서 종합력도 같거나 높은 덱이 있으면 뺀다)
//  2. 헬퍼: 목표 실효 스킬을 채우는 덱 중 종합력이 높은 덱부터 선택지로 보여 주고, 더 높은 실효 스킬 덱을 대안으로 보여 준다.
//     앵콜(buildEncoreGuide): 속성마다 그 속성 카드 5장으로 종합력이 가장 높은 덱(같으면 실효 스킬이 높은 덱)을 추천하고,
//     종합력을 조금 내주고 실효 스킬을 더 높일 수 있는 덱을 대안으로 보여 준다.
//  3. 목표에 못 미치면 스킬 레벨·캐릭터 랭크를 올리거나 새 카드를 얻는 경우를 계산해서 목표를 채우는 방법을 보여 준다.
// 실효 스킬 = 리더 스킬 + 나머지 4장 스킬 합 × 0.2. 카드 스킬 값은 덱 구성에 따라 달라질 수 있어서(블룸 페스티벌 등)
// 덱마다 라이브러리로 계산하고, 리더는 스킬 효과가 가장 큰 카드로 둔다(종합력은 리더와 상관없음).
import { CardCalculator, DeckCalculator, type CardDetail, type DeckDetail, type EventConfig } from "sekai-calculator";
import type { OwnedCard } from "./presets";

/** 카드 스킬 레벨 최대 */
export const MAX_SKILL_LEVEL = 4;

export interface GuideCard {
  cardId: number;
  skillScoreUp: number;
  power: number;
  masterRank: number;
}

export interface GuideDeck {
  /** 리더가 첫 카드 */
  cards: GuideCard[];
  effectiveSkill: number;
  power: number;
  /** 이 덱을 만들려면 스킬 레벨을 올려야 하는 카드 (앵콜 덱) */
  skillUps?: { cardId: number; from: number; to: number }[];
  /** 덱에 들어간 프리셋에 없는 카드 (앵콜 덱) */
  newCard?: number;
}

type SkillChange = { cardId: number; from: number; to: number };
type RankChange = { characterId: number; from: number; to: number };

/** 목표를 채우는 방법 하나 */
export type GuideWay =
  | {
      kind: "skillLevel";
      deck: GuideDeck;
      /** 스킬 레벨을 올릴 카드 */
      changes: { cardId: number; from: number; to: number }[];
    }
  | {
      kind: "characterRank";
      deck: GuideDeck;
      changes: { characterId: number; from: number; to: number }[];
    }
  | {
      kind: "training";
      deck: GuideDeck;
      /** 특훈할 카드 */
      cards: number[];
    }
  | {
      kind: "both";
      deck: GuideDeck;
      skill: { cardId: number; from: number; to: number }[];
      rank: { characterId: number; from: number; to: number }[];
      /** 특훈할 카드 */
      train?: number[];
    }
  | {
      kind: "newCard";
      deck: GuideDeck;
      cardId: number;
      /** 새 카드 스킬 레벨 1일 때 실효 스킬 */
      effectiveAt1: number;
      /** 덱에 쓴 새 카드 스킬 레벨 (1이면 얻기만 해도 지금보다 높아짐) */
      needSkillLevel: number;
      /** 새 카드 스킬 레벨 4일 때 실효 스킬 */
      effectiveAtMax?: number;
      /** 새 카드와 함께 덱의 다른 카드도 키울 때 (덱은 이 상태로 보여 줌): 필요한 것과 그때 실효 스킬 */
      full?: { skill: SkillChange[]; train: number[]; rank: RankChange[]; effectiveSkill: number };
    };

export interface HelperGuideResult {
  /** 목표 실효 스킬 (적었을 때만) */
  target: number | null;
  /** 고른 유닛 (없으면 유닛 제한 없음) */
  unit: string | null;
  /** 지금 카드로 실효 스킬이 가장 높은 덱 */
  best: GuideDeck;
  /** 여러 대안: 실효 스킬이 높은 다른 조합 (높은 순) */
  alternatives: GuideDeck[];
  /** 더 높이는 방법: 스킬 레벨·캐릭터 랭크 올리기, 프리셋에 없는 카드 얻기 (실효 스킬 높은 순) */
  upgrades: GuideWay[];
}

export interface GuideDeps {
  honorBonus: number;
  eventConfig: EventConfig;
  /** 보유 카드 (육성 상태 그대로) */
  owned: Record<number, OwnedCard>;
  /** 캐릭터 랭크 (없으면 1) */
  ranks: Record<number, number>;
  maxRank: number;
  /** 카드 → 캐릭터 */
  characterOf: Map<number, number>;
  /** 특훈할 수 있는 카드(★3·★4) */
  trainable?: Set<number>;
  /** 얻을 수 있는(출시된) 보유하지 않은 카드 중 새 카드 후보 (★4·생일) */
  newCardIds: number[];
  /** 카드 상세 계산: 카드와 육성 상태, 캐릭터 랭크(없는 캐릭터는 지금 랭크) */
  details: (cards: { cardId: number; owned: OwnedCard }[], ranks?: Record<number, number>) => Promise<CardDetail[]>;
  timeLimitMs?: number;
}

/** 가이드라인을 만들 수 없는 조건 (화면에 그대로 보여 줌) */
export class GuideError extends Error {}

type Entry = { ids: number[]; eff: number; power: number; key: string };

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const maxOf = (m: any) => num(m?.max);

/** 같은 캐릭터 카드 중 모든 면에서 다른 카드보다 약한 카드는 뺌 */
function dropDominated(cards: CardDetail[]): CardDetail[] {
  const byChar = new Map<number, CardDetail[]>();
  for (const c of cards) byChar.set(c.characterId, [...(byChar.get(c.characterId) ?? []), c]);
  const out: CardDetail[] = [];
  for (const list of byChar.values()) {
    out.push(
      ...list.filter(
        (a, i) =>
          !list.some(
            (b, j) => j !== i && CardCalculator.isCertainlyLessThan(a, b) && !(CardCalculator.isCertainlyLessThan(b, a) && j > i),
          ),
      ),
    );
  }
  return out;
}

/** 덱 계산기: 카드 5장 → 실효 스킬·종합력 (같은 카드 묶음은 한 번만 계산) */
function makeEvaluator(all: CardDetail[], honorBonus: number, ev: EventConfig) {
  const memo = new Map<string, Entry>();
  const detailOf = (cards: CardDetail[]): DeckDetail =>
    DeckCalculator.getDeckDetailByCards(
      cards,
      all,
      honorBonus,
      ev.cardBonusCountLimit,
      ev.worldBloomDifferentAttributeBonuses,
      ev.totalPowerLimit,
    );
  const evaluate = (cards: CardDetail[]): Entry => {
    const key = cards
      .map((c) => c.cardId)
      .sort((a, b) => a - b)
      .join(",");
    const hit = memo.get(key);
    if (hit) return hit;
    const d = detailOf(cards);
    let lead = 0;
    let sum = 0;
    d.cards.forEach((c, i) => {
      sum += c.skill.scoreUp;
      if (c.skill.scoreUp > d.cards[lead].skill.scoreUp) lead = i;
    });
    const top = d.cards[lead].skill.scoreUp;
    const ids = d.cards.map((c) => c.cardId);
    const order = [ids[lead], ...ids.filter((_, i) => i !== lead)];
    const entry = { ids: order, eff: top + (sum - top) * 0.2, power: d.power.total, key };
    memo.set(key, entry);
    return entry;
  };
  /** 화면용: 리더 순서대로 다시 계산 */
  const toDeck = (e: Entry, byId: Map<number, CardDetail>): GuideDeck => {
    const d = detailOf(e.ids.map((id) => byId.get(id)!));
    return {
      cards: d.cards.map((c) => ({ cardId: c.cardId, skillScoreUp: c.skill.scoreUp, power: c.power.total, masterRank: c.masterRank })),
      effectiveSkill: e.eff,
      power: e.power,
    };
  };
  return { evaluate, memo, toDeck };
}

/**
 * 실효 스킬과 종합력을 여러 비율로 섞은 기준으로 언덕 오르기를 해서, 찾은 덱 전부를 돌려준다.
 * mustInclude가 있으면 그 카드를 꼭 넣은 덱만 찾는다.
 */
function explore(
  pool: CardDetail[],
  evaluate: (cards: CardDetail[]) => Entry,
  target: number | null,
  deadline: number,
  mustInclude?: CardDetail,
  /** 실효 스킬만 볼 때 (헬퍼 덱): 종합력은 같은 실효 스킬끼리 고를 때만 씀 */
  skillOnly = false,
) {
  const free = dropDominated(pool).filter((c) => !mustInclude || c.characterId !== mustInclude.characterId);
  const nFixed = mustInclude ? 1 : 0;
  const S = (c: CardDetail) => maxOf(c.skill);
  const P = (c: CardDetail) => maxOf(c.power);

  const climb = (start: CardDetail[], obj: (e: Entry) => number, allow?: (c: CardDetail) => boolean) => {
    let deck = start;
    let best = obj(evaluate(deck));
    while (Date.now() < deadline) {
      let improved = false;
      const alts: { c: CardDetail; s: number }[][] = [];
      for (let i = nFixed; i < 5; i++) {
        const used = new Set(deck.filter((_, j) => j !== i).map((c) => c.characterId));
        alts[i] = [];
        for (const c of free) {
          if (c === deck[i] || used.has(c.characterId) || (allow && !allow(c))) continue;
          const next = [...deck];
          next[i] = c;
          const s = obj(evaluate(next));
          if (s > best + 1e-9) {
            best = s;
            deck = next;
            improved = true;
          } else if (!improved) alts[i].push({ c, s });
        }
      }
      if (improved) continue;
      // 두 장 함께 바꾸기 (리더가 바뀌는 조합처럼 한 장씩은 손해인 경우)
      const tops = alts.map((l) => (l ?? []).sort((a, b) => b.s - a.s).slice(0, 5).map((x) => x.c));
      pairs: for (let i = nFixed; i < 5; i++) {
        for (let j = i + 1; j < 5; j++) {
          for (const ci of tops[i] ?? []) {
            for (const cj of tops[j] ?? []) {
              if (ci.characterId === cj.characterId) continue;
              const next = [...deck];
              next[i] = ci;
              next[j] = cj;
              const s = obj(evaluate(next));
              if (s > best + 1e-9) {
                best = s;
                deck = next;
                improved = true;
                break pairs;
              }
            }
          }
        }
      }
      if (!improved) break;
    }
    return deck;
  };

  const fill = (sorted: CardDetail[], offset = 0, inGroup?: (c: CardDetail) => boolean) => {
    const deck: CardDetail[] = mustInclude ? [mustInclude] : [];
    const used = new Set(deck.map((c) => c.characterId));
    const list = inGroup ? [...sorted.filter(inGroup), ...sorted.filter((c) => !inGroup(c))] : sorted.slice(offset);
    for (const c of list) {
      if (deck.length === 5) break;
      if (!used.has(c.characterId)) {
        deck.push(c);
        used.add(c.characterId);
      }
    }
    return deck.length === 5 ? deck : null;
  };

  // 실효 스킬 1%를 종합력 몇으로 볼지 (λ: 종합력 1000당 점수). 0이면 실효 스킬만, 아주 크면 종합력만
  const lambdas = skillOnly ? [1e-6] : [0, 0.01, 0.03, 0.1, 0.3, 1, 3, 1e4];
  const goal = (lambda: number, constrained: boolean) => (e: Entry) => {
    const base = e.eff + (lambda * e.power) / 1000;
    if (!constrained || target === null) return base;
    // 목표를 못 채운 덱은 아주 낮게, 실효 스킬이 높을수록 조금 높게 (목표 쪽으로 움직이게)
    return e.eff >= target - 1e-9 ? base : -1e9 + e.eff * 1e4 + base * 1e-3;
  };
  const runs: { lambda: number; constrained: boolean }[] = [
    ...lambdas.map((lambda) => ({ lambda, constrained: false })),
    ...(target !== null ? [0.01, 0.1, 1, 1e4].map((lambda) => ({ lambda, constrained: true })) : []),
  ];
  for (const { lambda, constrained } of runs) {
    if (Date.now() >= deadline) break;
    const metric = (c: CardDetail) => S(c) + (lambda * P(c)) / 1000 / 5;
    const sorted = [...free].sort((a, b) => metric(b) - metric(a));
    const obj = goal(lambda, constrained);
    for (let offset = 0; offset < (skillOnly ? 6 : 2); offset++) {
      const start = fill(sorted, offset);
      if (start) climb(start, obj);
    }
    // 종합력을 중시할 때는 같은 속성·유닛으로 맞춘 덱도 시작점으로 (에어리어 아이템 보너스).
    // 실효 스킬만 볼 때도 유닛·속성에 따라 커지는 스킬(블룸 페스티벌 등)이 있어서 같은 시작점을 씀
    if (lambda >= 1 || skillOnly) {
      const groups: ((c: CardDetail) => boolean)[] = [
        ...Array.from(new Set(free.map((c) => c.attr))).map((a) => (c: CardDetail) => c.attr === a),
        ...Array.from(new Set(free.flatMap((c) => c.units))).map((u) => (c: CardDetail) => c.units.includes(u)),
      ];
      for (const g of groups) {
        if (Date.now() >= deadline) break;
        const start = fill(sorted, 0, g);
        if (start) climb(climb(start, obj, g), obj);
      }
    }
  }
}

/** 찾은 덱 중 "실효 스킬과 종합력이 모두 같거나 높은 다른 덱이 없는 덱"만, 종합력 높은 순 */
function frontier(entries: Iterable<Entry>, mustId?: number): Entry[] {
  const list = [...entries].filter((e) => mustId === undefined || e.ids.includes(mustId)).sort((a, b) => b.power - a.power || b.eff - a.eff);
  const out: Entry[] = [];
  let bestEff = -Infinity;
  for (const e of list) {
    if (e.eff > bestEff + 1e-6) {
      out.push(e);
      bestEff = e.eff;
    }
  }
  return out;
}

/** 목록에서 고르게 n개 (처음과 끝은 꼭 포함) */
function spread<T>(list: T[], n: number): T[] {
  if (list.length <= n) return list;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(list[Math.round((i * (list.length - 1)) / (n - 1))]);
  return Array.from(new Set(out));
}

/**
 * 헬퍼 덱: 종합력은 보지 않고 실효 스킬이 가장 높은 덱과 여러 대안, 그리고 더 높이는 방법
 * (스킬 레벨 4, 캐릭터 랭크, 둘 다, 프리셋에 없는 카드)을 찾는다. unit이 있으면 그 유닛 카드로만 짠다.
 */
export async function buildHelperGuide(target: number | null, unit: string | null, deps: GuideDeps): Promise<HelperGuideResult> {
  const budget = deps.timeLimitMs ?? 12_000;
  const start = Date.now();
  const remaining = () => budget - (Date.now() - start);
  const inUnit = (c: CardDetail) => !unit || c.units.includes(unit);
  const ownedList = Object.entries(deps.owned).map(([id, o]) => ({ cardId: Number(id), owned: o }));
  const base = await deps.details(ownedList);
  const pool = base.filter(inUnit);
  if (new Set(pool.map((c) => c.characterId)).size < 5) {
    throw new GuideError(
      unit
        ? "이 유닛 카드의 캐릭터가 5명보다 적어서 덱을 만들 수 없어요. 다른 유닛을 고르거나 '유닛 없음'으로 계산해 주세요."
        : "서로 다른 캐릭터의 카드가 5명 이상 필요해요.",
    );
  }
  const byId = new Map(base.map((c) => [c.cardId, c]));
  const ev = makeEvaluator(base, deps.honorBonus, deps.eventConfig);
  explore(pool, ev.evaluate, null, start + budget * 0.35, undefined, true);
  const ranked = [...ev.memo.values()].sort((a, b) => b.eff - a.eff || b.power - a.power);
  const bestE = ranked[0];
  const best = ev.toDeck(bestE, byId);

  // 대안: 실효 스킬이 높은 순으로, 앞서 고른 덱과 카드가 2장 이상 다른 덱만 (최대 4개)
  const alts: Entry[] = [];
  for (const e of ranked.slice(1)) {
    if (alts.length >= 4) break;
    const differs = [bestE, ...alts].every((x) => e.ids.filter((id) => !x.ids.includes(id)).length >= 2);
    if (differs) alts.push(e);
  }

  /** 프리셋에 없는 카드를 얻었다고 칠 때 그 카드의 육성 상태 (보유 카드처럼 다룸) */
  let extraOwned: Record<number, OwnedCard> = {};
  const ownedOf = (id: number) => extraOwned[id] ?? deps.owned[id];
  const curLevel = (id: number) => Math.min(MAX_SKILL_LEVEL, Math.max(1, Math.round(ownedOf(id)?.skillLevel ?? 1)));
  const curRank = (ch: number) => Math.min(deps.maxRank, Math.max(1, Math.round(deps.ranks[ch] ?? 1)));
  const allRanks = (r: (ch: number) => number) => Object.fromEntries(Array.from({ length: 26 }, (_, i) => [i + 1, r(i + 1)]));
  const upgrades: GuideWay[] = [];
  const gain = (e: Entry) => e.eff > bestE.eff + 1e-6;

  /** 카드 상세를 바꿔서 다시 찾은 가장 높은 실효 스킬 덱 */
  const searchWith = async (list: { cardId: number; owned: OwnedCard }[], ranks: Record<number, number> | undefined, share: number) => {
    const cards = await deps.details(list, ranks);
    const e2 = makeEvaluator(cards, deps.honorBonus, deps.eventConfig);
    explore(cards.filter(inUnit), e2.evaluate, null, Date.now() + Math.max(300, remaining() * share), undefined, true);
    return [...e2.memo.values()].sort((a, b) => b.eff - a.eff || b.power - a.power)[0];
  };

  const isTrained = (id: number) => Boolean(ownedOf(id)?.trained);
  const canTrain = (id: number) => Boolean(deps.trainable?.has(id)) && !isTrained(id);

  /** 덱 하나의 육성 상태: 카드별 스킬 레벨·특훈, 캐릭터별 랭크 */
  type Setup = { level: Map<number, number>; train: Set<number>; rank: Map<number, number> };
  /** 정해진 덱을 그 육성 상태로 계산 */
  const evalSetup = async (ids: number[], st: Setup) => {
    const ranks = allRanks((ch) => st.rank.get(ch) ?? curRank(ch));
    const ds = await deps.details(
      ids.map((id) => ({
        cardId: id,
        owned: { ...ownedOf(id), skillLevel: st.level.get(id) ?? curLevel(id), trained: st.train.has(id) || isTrained(id) },
      })),
      st.rank.size > 0 ? ranks : undefined,
    );
    const evx = makeEvaluator(base, deps.honorBonus, deps.eventConfig);
    const e = evx.evaluate(ds);
    return { e, deck: evx.toDeck(e, new Map(ds.map((c) => [c.cardId, c]))) };
  };
  /**
   * 덱(ids)이 goal에 닿는 데 꼭 필요한 것만 남김: 스킬 레벨 4·특훈·캐릭터 랭크 중 되돌려도 goal을 유지하는 것은 뺌.
   * 랭크는 덱 캐릭터 공통으로 가장 낮은 R을 먼저 찾고, 그다음 캐릭터마다 필요 없는 것을 뺌.
   */
  const minimalSetup = async (ids: number[], opts: { skill: boolean; train: boolean; rank: boolean }, goal: number) => {
    const chars = Array.from(new Set(ids.map((id) => deps.characterOf.get(id)!)));
    const st: Setup = {
      level: new Map(opts.skill ? ids.filter((id) => curLevel(id) < MAX_SKILL_LEVEL).map((id) => [id, MAX_SKILL_LEVEL]) : []),
      train: new Set(opts.train ? ids.filter(canTrain) : []),
      rank: new Map(opts.rank ? chars.filter((ch) => curRank(ch) < deps.maxRank).map((ch) => [ch, deps.maxRank]) : []),
    };
    const ok = async (x: Setup) => (await evalSetup(ids, x)).e.eff >= goal - 1e-6;
    if (!(await ok(st))) return null;
    // 랭크: 공통 R을 가장 낮게
    if (st.rank.size > 0) {
      const withR = (R: number): Setup => ({ ...st, rank: new Map([...st.rank.keys()].map((ch) => [ch, Math.max(curRank(ch), R)])) });
      let lo = 1;
      let hi = deps.maxRank;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (await ok(withR(mid))) hi = mid;
        else lo = mid + 1;
      }
      st.rank = withR(hi).rank;
      for (const [ch, r] of [...st.rank]) if (r <= curRank(ch)) st.rank.delete(ch);
      // 랭크를 올려도 스킬이 달라지지 않는 캐릭터는 뺌
      for (const ch of [...st.rank.keys()]) {
        const r = st.rank.get(ch)!;
        st.rank.delete(ch);
        if (!(await ok(st))) st.rank.set(ch, r);
      }
    }
    // 특훈·스킬 레벨: 하나씩 되돌려 보고, goal을 유지하면 뺌
    for (const id of [...st.train]) {
      st.train.delete(id);
      if (!(await ok(st))) st.train.add(id);
    }
    for (const id of [...st.level.keys()]) {
      const lv = st.level.get(id)!;
      st.level.delete(id);
      if (!(await ok(st))) st.level.set(id, lv);
    }
    const { deck } = await evalSetup(ids, st);
    const skill = [...st.level].map(([cardId, to]) => ({ cardId, from: curLevel(cardId), to }));
    return {
      deck: skill.length > 0 ? { ...deck, skillUps: skill } : deck,
      skill,
      train: [...st.train],
      rank: [...st.rank].map(([characterId, to]) => ({ characterId, from: curRank(characterId), to })),
    };
  };

  const maxSkillOwned = ownedList.map((c) => ({ ...c, owned: { ...c.owned, skillLevel: MAX_SKILL_LEVEL } }));
  const trainedOwned = ownedList.map((c) => ({ ...c, owned: { ...c.owned, trained: c.owned.trained || canTrain(c.cardId) } }));
  const allMaxOwned = trainedOwned.map((c) => ({ ...c, owned: { ...c.owned, skillLevel: MAX_SKILL_LEVEL } }));
  const maxRanks = allRanks(() => deps.maxRank);
  const skillUp = ownedList.some((c) => curLevel(c.cardId) < MAX_SKILL_LEVEL);
  const rankUp = Array.from({ length: 26 }, (_, i) => i + 1).some((ch) => curRank(ch) < deps.maxRank);
  const trainUp = ownedList.some((c) => canTrain(c.cardId));
  let single = bestE.eff;

  // 1) 스킬 레벨을 4로 올리면
  if (skillUp) {
    const top = await searchWith(maxSkillOwned, undefined, 0.15);
    const m = gain(top) ? await minimalSetup(top.ids, { skill: true, train: false, rank: false }, top.eff) : null;
    if (m && m.skill.length > 0) {
      single = Math.max(single, top.eff);
      upgrades.push({ kind: "skillLevel", deck: m.deck, changes: m.skill });
    }
  }
  // 2) 특훈하면 (블룸 페스티벌 카드는 특훈해야 각성 후 스킬을 쓸 수 있음)
  if (trainUp && remaining() > 500) {
    const top = await searchWith(trainedOwned, undefined, 0.15);
    const m = gain(top) ? await minimalSetup(top.ids, { skill: false, train: true, rank: false }, top.eff) : null;
    if (m && m.train.length > 0) {
      single = Math.max(single, top.eff);
      upgrades.push({ kind: "training", deck: m.deck, cards: m.train });
    }
  }
  // 3) 캐릭터 랭크를 올리면 (캐릭터 랭크에 따라 커지는 스킬)
  if (rankUp && remaining() > 500) {
    const top = await searchWith(ownedList, maxRanks, 0.15);
    const m = gain(top) ? await minimalSetup(top.ids, { skill: false, train: false, rank: true }, top.eff) : null;
    if (m && m.rank.length > 0) {
      single = Math.max(single, top.eff);
      upgrades.push({ kind: "characterRank", deck: m.deck, changes: m.rank });
    }
  }
  // 4) 모두 함께 (하나씩보다 더 높을 때만)
  if ((skillUp ? 1 : 0) + (rankUp ? 1 : 0) + (trainUp ? 1 : 0) >= 2 && remaining() > 500) {
    const top = await searchWith(allMaxOwned, rankUp ? maxRanks : undefined, 0.2);
    if (top.eff > single + 1e-6) {
      const m = await minimalSetup(top.ids, { skill: skillUp, train: trainUp, rank: rankUp }, top.eff);
      if (m) upgrades.push({ kind: "both", deck: m.deck, skill: m.skill, rank: m.rank, train: m.train });
    }
  }

  // 5) 프리셋에 없는 카드를 얻으면 (특훈·마스터 랭크 0으로 얻었다고 치고, 스킬 레벨 1과 4로 계산)
  const fresh: OwnedCard = { trained: true, masterRank: 0, skillLevel: 1, canvas: false, storyFirst: false, storySecond: false };
  const newIds = deps.newCardIds;
  if (newIds.length > 0 && remaining() > 300) {
    const at1 = (await deps.details(newIds.map((cardId) => ({ cardId, owned: fresh })))).filter(inUnit);
    const atMax = await deps.details(at1.map((c) => ({ cardId: c.cardId, owned: { ...fresh, skillLevel: MAX_SKILL_LEVEL } })));
    const maxById = new Map(atMax.map((c) => [c.cardId, c]));
    const decks = [bestE, ...alts].slice(0, 3).map((e) => e.ids.map((id) => byId.get(id)!));
    /** 새 카드를 넣은 가장 높은 덱 (지금 좋은 덱들의 한 자리를 바꿔 봄) */
    const bestWith = (nc: CardDetail) => {
      const evx = makeEvaluator([...base, nc], deps.honorBonus, deps.eventConfig);
      let top: Entry | null = null;
      for (const deck of decks) {
        const same = deck.findIndex((c) => c.characterId === nc.characterId);
        for (const i of same >= 0 ? [same] : [0, 1, 2, 3, 4]) {
          const next = [...deck];
          next[i] = nc;
          const e = evx.evaluate(next);
          if (!top || e.eff > top.eff) top = e;
        }
      }
      return { top: top!, evx };
    };
    const scored = at1
      .map((nc) => {
        const one = bestWith(nc);
        const mx = maxById.get(nc.cardId);
        const four = mx ? bestWith(mx) : one;
        return { nc, mx, one, four };
      })
      .filter((x) => gain(x.four.top))
      .sort((a, b) => b.four.top.eff - a.four.top.eff || b.one.top.eff - a.one.top.eff)
      .slice(0, 4);
    for (const x of scored) {
      // 스킬 레벨 1로도 지금보다 높으면 레벨 1 덱(레벨 4일 때 값은 따로 알려 줌), 아니면 레벨 4 덱
      const useOne = gain(x.one.top);
      const pick = useOne ? x.one : x.four;
      const card = useOne ? x.nc : x.mx ?? x.nc;
      const deck = pick.evx.toDeck(pick.top, new Map([...base, card].map((c) => [c.cardId, c])));
      // 새 카드와 함께 덱의 다른 카드도 키우면(스킬 레벨 4·특훈·캐릭터 랭크) 얼마까지 오르는지
      let full: { deck: GuideDeck; skill: SkillChange[]; train: number[]; rank: RankChange[] } | undefined;
      if (remaining() > 200) {
        extraOwned = { [x.nc.cardId]: fresh };
        const ids = x.four.top.ids;
        const chars = Array.from(new Set(ids.map((id) => deps.characterOf.get(id)!)));
        const all = await evalSetup(ids, {
          level: new Map(ids.filter((id) => curLevel(id) < MAX_SKILL_LEVEL).map((id) => [id, MAX_SKILL_LEVEL])),
          train: new Set(ids.filter(canTrain)),
          rank: new Map(chars.filter((ch) => curRank(ch) < deps.maxRank).map((ch) => [ch, deps.maxRank])),
        });
        if (all.e.eff > x.four.top.eff + 1e-6) {
          const m = await minimalSetup(ids, { skill: true, train: true, rank: true }, all.e.eff);
          if (m) full = { deck: m.deck, skill: m.skill, train: m.train, rank: m.rank };
        }
        extraOwned = {};
      }
      upgrades.push({
        kind: "newCard",
        deck: full?.deck ?? deck,
        cardId: x.nc.cardId,
        effectiveAt1: x.one.top.eff,
        needSkillLevel: useOne ? 1 : MAX_SKILL_LEVEL,
        effectiveAtMax: x.four.top.eff,
        full: full && { skill: full.skill, train: full.train, rank: full.rank, effectiveSkill: full.deck.effectiveSkill },
      });
    }
  }

  upgrades.sort((a, b) => b.deck.effectiveSkill - a.deck.effectiveSkill);
  return {
    target,
    unit,
    best,
    alternatives: alts.map((e) => ev.toDeck(e, byId)),
    upgrades,
  };
}

export const ATTRS = ["cute", "cool", "pure", "happy", "mysterious"] as const;
export type GuideAttr = (typeof ATTRS)[number];

export interface EncoreAttrResult {
  attr: GuideAttr;
  /** 그 속성 카드로 만들 수 있는 캐릭터 수 (5 미만이면 덱을 못 만듦) */
  characters: number;
  /** 추천 앵콜 덱: 종합력이 가장 높은 덱 (같으면 실효 스킬이 높은 덱) */
  best: GuideDeck | null;
  /** 더 나은 대안: 종합력을 조금 내주고 실효 스킬을 더 높인 덱 (실효 스킬 낮은 순, 가장 높은 덱 포함) */
  better: GuideDeck[];
  /** 스킬 레벨을 올려야 하는 덱을 추천했을 때: 지금 그대로 만들 수 있는 가장 좋은 덱 */
  current?: GuideDeck;
  /** 프리셋에 없는 카드를 얻고 스킬 레벨을 4로 올리면 더 좋아지는 경우 (종합력 높은 순) */
  newCards?: EncoreNewCard[];
}

/** 앵콜 덱: 새 카드를 얻었을 때 (새 카드와 덱의 다른 카드 모두 스킬 레벨 4로 계산) */
export interface EncoreNewCard {
  cardId: number;
  /** 새 카드를 넣으면 종합력이 더 높아질 때: 종합력이 가장 높은 덱 */
  power?: GuideDeck;
  /** 새 카드를 넣으면 실스업이 더 높아질 때: 실스업이 가장 높은 덱 (종합력 덱과 같으면 없음) */
  skill?: GuideDeck;
  /** 비교 기준: 새 카드 없이 스킬 레벨만 4로 올렸을 때 종합력 최고 덱의 종합력과, 실스업 최고 */
  basePower: number;
  baseSkill: number;
}

export interface EncoreGuideResult {
  /** 목표 실효 스킬 (적었을 때만) */
  target: number | null;
  /** 고른 유닛 (없으면 유닛 제한 없음) */
  unit: string | null;
  attrs: EncoreAttrResult[];
}

/** 앵콜 덱: 속성마다 그 속성 카드 5장으로 만든 종합력이 가장 높은 덱과, 실효 스킬을 더 높인 대안 */
export async function buildEncoreGuide(target: number | null, unit: string | null, deps: GuideDeps): Promise<EncoreGuideResult> {
  // 유닛을 고르면 그 유닛 카드로만 (버추얼 싱어는 지원 유닛 기준)
  const inUnit = (c: CardDetail) => !unit || c.units.includes(unit);
  const budget = deps.timeLimitMs ?? 12_000;
  const ownedList = Object.entries(deps.owned).map(([id, o]) => ({ cardId: Number(id), owned: o }));
  const base = await deps.details(ownedList);
  const byId = new Map(base.map((c) => [c.cardId, c]));
  // 스킬 레벨을 모두 최대로 올렸을 때의 카드 (스킬 레벨을 올리면 더 좋은 앵콜 덱이 되는지 보려고)
  const curLevel = (id: number) => Math.min(MAX_SKILL_LEVEL, Math.max(1, Math.round(deps.owned[id]?.skillLevel ?? 1)));
  const canLevelUp = ownedList.some((c) => curLevel(c.cardId) < MAX_SKILL_LEVEL);
  const maxed = canLevelUp
    ? await deps.details(ownedList.map((c) => ({ ...c, owned: { ...c.owned, skillLevel: MAX_SKILL_LEVEL } })))
    : null;
  const maxById = new Map((maxed ?? []).map((c) => [c.cardId, c]));
  const runs = maxed ? 2 : 1;

  /** 한 속성의 앵콜 덱: 추천(종합력 최고)과 대안 */
  const solve = (cards: CardDetail[], attr: GuideAttr, deadline: number) => {
    const pool = cards.filter((c) => c.attr === attr && inUnit(c));
    const ev = makeEvaluator(cards, deps.honorBonus, deps.eventConfig);
    explore(pool, ev.evaluate, target, deadline);
    const front = frontier(ev.memo.values());
    const top = front[0];
    // 대안: 실효 스킬이 일정 이상씩 오르는 덱만, 가장 높은 덱 포함 최대 3개
    const step = Math.max(2, (front[front.length - 1].eff - top.eff) / 8);
    const thin: Entry[] = [];
    let last = top.eff;
    for (const e of front.slice(1)) {
      if (e.eff >= last + step) {
        thin.push(e);
        last = e.eff;
      }
    }
    const highest = front[front.length - 1];
    if (highest !== top && thin[thin.length - 1] !== highest) {
      if (thin.length > 0 && highest.eff - thin[thin.length - 1].eff < step) thin.pop();
      thin.push(highest);
    }
    return { ev, top, highest, better: spread(thin, 3) };
  };
  /** 스킬 레벨을 올린 덱: 올려야 하는 카드 표시 */
  const withUps = (d: GuideDeck): GuideDeck => {
    const ups = d.cards
      .filter((c) => curLevel(c.cardId) < MAX_SKILL_LEVEL)
      .map((c) => ({ cardId: c.cardId, from: curLevel(c.cardId), to: MAX_SKILL_LEVEL }));
    return ups.length > 0 ? { ...d, skillUps: ups } : d;
  };

  // 프리셋에 없는 카드 후보 (특훈·마스터 랭크 0·스킬 레벨 4로 얻었다고 침)
  const fresh: OwnedCard = { trained: true, masterRank: 0, skillLevel: MAX_SKILL_LEVEL, canvas: false, storyFirst: false, storySecond: false };
  const newPool = deps.newCardIds.length > 0 ? (await deps.details(deps.newCardIds.map((cardId) => ({ cardId, owned: fresh })))).filter(inUnit) : [];
  const levelCards = maxed ?? base;
  const levelById = new Map(levelCards.map((c) => [c.cardId, c]));
  /** 새 카드를 얻으면 더 좋아지는 앵콜 덱 (기준 덱들의 한 자리를 새 카드로 바꿔 봄) */
  const newCardsFor = (attr: GuideAttr, ref: { top: Entry; highest: Entry }): EncoreNewCard[] => {
    const decks = [ref.top, ref.highest].map((e) => e.ids.map((id) => levelById.get(id)!));
    const out: { nc: CardDetail; p: Entry; s: Entry; evx: ReturnType<typeof makeEvaluator> }[] = [];
    for (const nc of newPool) {
      if (nc.attr !== attr) continue;
      const evx = makeEvaluator([...levelCards, nc], deps.honorBonus, deps.eventConfig);
      let p: Entry | null = null;
      let sk: Entry | null = null;
      for (const deck of decks) {
        const same = deck.findIndex((c) => c.characterId === nc.characterId);
        for (const i of same >= 0 ? [same] : [0, 1, 2, 3, 4]) {
          const next = [...deck];
          next[i] = nc;
          const e = evx.evaluate(next);
          if (!p || e.power > p.power || (e.power === p.power && e.eff > p.eff)) p = e;
          if (!sk || e.eff > sk.eff || (e.eff === sk.eff && e.power > sk.power)) sk = e;
        }
      }
      if (p!.power > ref.top.power || sk!.eff > ref.highest.eff + 1e-6) out.push({ nc, p: p!, s: sk!, evx });
    }
    // 종합력이 오르는 카드 2장까지 먼저, 나머지는 실스업이 오르는 카드로 채움 (모두 4장까지)
    const byPower = out.filter((x) => x.p.power > ref.top.power).sort((a, b) => b.p.power - a.p.power || b.p.eff - a.p.eff);
    const bySkill = out.filter((x) => x.s.eff > ref.highest.eff + 1e-6).sort((a, b) => b.s.eff - a.s.eff || b.s.power - a.s.power);
    const picked: typeof out = [];
    for (const x of [...byPower.slice(0, 2), ...bySkill, ...byPower.slice(2)]) {
      if (picked.length >= 4) break;
      if (!picked.includes(x)) picked.push(x);
    }
    return picked.map((x) => {
      const byIdx = new Map([...levelCards, x.nc].map((c) => [c.cardId, c]));
      const mark = (d: GuideDeck): GuideDeck => ({ ...withUps(d), newCard: x.nc.cardId });
      const powerUp = x.p.power > ref.top.power;
      const skillUp = x.s.eff > ref.highest.eff + 1e-6 && !(powerUp && x.s.key === x.p.key);
      return {
        cardId: x.nc.cardId,
        power: powerUp ? mark(x.evx.toDeck(x.p, byIdx)) : undefined,
        skill: skillUp ? mark(x.evx.toDeck(x.s, byIdx)) : undefined,
        basePower: ref.top.power,
        baseSkill: ref.highest.eff,
      };
    });
  };

  const attrs: EncoreAttrResult[] = [];
  ATTRS.forEach((attr, i) => {
    const characters = new Set(base.filter((c) => c.attr === attr && inUnit(c)).map((c) => c.characterId)).size;
    if (characters < 5) {
      attrs.push({ attr, characters, best: null, better: [] });
      return;
    }
    // 남은 속성 수만큼 시간을 나눔
    const slice = budget / (ATTRS.length - i + 1) / runs;
    const now = solve(base, attr, Date.now() + slice);
    const nowBest = now.ev.toDeck(now.top, byId);
    const nowBetter = now.better.map((e) => now.ev.toDeck(e, byId));
    let ref: { top: Entry; highest: Entry } = now;
    if (maxed) {
      const up = solve(maxed, attr, Date.now() + slice);
      ref = up;
      // 스킬 레벨을 올리면 더 좋은 앵콜 덱(종합력이 같거나 높고 실효 스킬이 더 높은 덱)이 되면 그 덱을 추천
      const upBest = withUps(up.ev.toDeck(up.top, maxById));
      if (
        upBest.skillUps &&
        (up.top.power > now.top.power || (up.top.power === now.top.power && up.top.eff > now.top.eff + 1e-6))
      ) {
        attrs.push({
          attr,
          characters,
          best: upBest,
          better: up.better.map((e) => withUps(up.ev.toDeck(e, maxById))),
          current: nowBest,
          newCards: newCardsFor(attr, up),
        });
        return;
      }
    }
    attrs.push({ attr, characters, best: nowBest, better: nowBetter, newCards: newCardsFor(attr, ref) });
  });
  return { target, unit, attrs };
}
