// 덱 탐색 (서버·브라우저 공용). 라이브러리의 전체 탐색은 보유 카드가 많고 보너스 캐릭터가 여러 유닛에 흩어진 이벤트에서
// 몇 분씩 걸리는 일이 있어서, 직접 만든 빠른 탐색을 쓴다.
// 방법: 여러 기준(이벤트 보너스, 종합력, 스킬)으로 시작 덱을 만들고, 한 자리씩 다른 카드로 바꿔 보며
// 이벤트 포인트가 오르는 동안 계속 바꾼다(언덕 오르기). 바꿔 보는 중에 본 덱도 모두 후보로 모아 상위 덱을 고른다.
// 과거 이벤트로 비교했을 때 라이브러리 결과보다 낮은 경우가 없었고, 보너스 캐릭터가 흩어진 이벤트에서는 더 좋은 덱을 찾기도 했다.
// 실효 스킬 최소 기준이 있으면, 기준을 채우지 못한 덱은 후보에서 빼고 탐색도 기준을 채우는 쪽으로 움직인다.
import { CardCalculator, DeckCalculator, type CardDetail, type DeckDetail, type EventConfig } from "sekai-calculator";

export type ScoredDeck = DeckDetail & { score: number };

export interface SearchSpec {
  /** 꼭 넣을 카드 */
  cards: number[];
  /** 리더 자리에 고정할 카드 (cards 중 하나) */
  leader: number | null;
  /** 꼭 넣을 캐릭터 (그 캐릭터 카드 중 가장 좋은 것을 고름) */
  characters: number[];
  /** 리더로 고정할 캐릭터 (characters 중 하나) */
  leaderCharacter: number | null;
  /** 실효 스킬(리더 스킬 + 나머지 4장 스킬 합 × 0.2)이 이 값(%) 이상인 덱만 */
  minEffectiveSkill?: number | null;
}

export interface SearchContext {
  /** 후보 카드 (월드 링크 유닛 등으로 걸러진 것) */
  pool: CardDetail[];
  /** 보유 카드 전체 (서포트 덱 보너스 계산용) */
  allCards: CardDetail[];
  honorBonus: number;
  eventConfig: EventConfig;
  /** 덱 상세 → 이벤트 포인트 */
  score: (deck: DeckDetail) => number;
  /** 이 시간이 지나면 그때까지 찾은 덱으로 끝냄 */
  timeLimitMs?: number;
}

export class DeckSearchError extends Error {}

/** 두 장 함께 바꾸기에서 자리마다 짝지어 볼 후보 수 */
const PAIR_CANDIDATES = 6;

/** 같은 캐릭터 카드 중 모든 면(종합력·스킬·이벤트 보너스)에서 다른 카드보다 약한 카드는 뺌 (같은 카드는 하나만 남김) */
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

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
// 카드 상세 값(조건별 값 묶음)의 최댓값
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const maxOf = (m: any) => num(m?.max);

/** 실효 스킬: 리더(첫 카드) 스킬 + 나머지 4장 스킬 합 × 0.2 */
const effectiveOf = (detail: DeckDetail) =>
  detail.cards.reduce((sum, c, i) => sum + (i === 0 ? c.skill.scoreUp : c.skill.scoreUp * 0.2), 0);

/** 카드 순서 그대로(첫 카드가 리더) 덱 상세를 계산 */
function deckDetailOf(ctx: SearchContext, order: CardDetail[]): DeckDetail {
  return DeckCalculator.getDeckDetailByCards(
    order,
    ctx.allCards,
    ctx.honorBonus,
    ctx.eventConfig.cardBonusCountLimit,
    ctx.eventConfig.worldBloomDifferentAttributeBonuses,
    // 종합력 상한이 있는 이벤트(일부 월드 링크 등)는 상한을 넘는 종합력을 잘라서 계산
    ctx.eventConfig.totalPowerLimit,
  );
}

/**
 * 정해진 5장 덱 하나를 그대로 평가 (저장한 덱·직접 만든 덱 비교용).
 * 카드 순서를 바꾸지 않으며 첫 카드가 리더다.
 */
export function evaluateDeck(ctx: SearchContext, cardIds: number[]): ScoredDeck {
  if (cardIds.length !== 5) throw new DeckSearchError("덱은 카드 5장으로 만들어야 해요.");
  const byId = new Map(ctx.allCards.map((c) => [c.cardId, c]));
  const order = cardIds.map((id) => byId.get(id));
  const missing = order.filter((c) => !c).length;
  if (missing > 0) {
    throw new DeckSearchError(
      `지금 조건에서 쓸 수 없는 카드가 ${missing}장 있어요. (보유 카드에서 빠졌거나, 고른 이벤트가 끝난 뒤에 나온 카드)`,
    );
  }
  const cards = order as CardDetail[];
  if (new Set(cards.map((c) => c.characterId)).size !== 5) {
    throw new DeckSearchError("같은 캐릭터 카드가 두 장 들어 있어요. 한 덱에는 캐릭터마다 한 장만 넣을 수 있어요.");
  }
  const detail = deckDetailOf(ctx, cards);
  const score = ctx.score(detail);
  if (!Number.isFinite(score)) throw new DeckSearchError("이 덱의 점수를 계산하지 못했어요.");
  return Object.assign(detail, { score });
}

export function searchDecks(ctx: SearchContext, spec: SearchSpec, limit = 3): ScoredDeck[] {
  const deadline = Date.now() + (ctx.timeLimitMs ?? 20_000);
  const byId = new Map(ctx.allCards.map((c) => [c.cardId, c]));
  const fixedCards = spec.cards.map((id) => byId.get(id)).filter((c): c is CardDetail => Boolean(c));
  const fixedCardChars = new Set(fixedCards.map((c) => c.characterId));
  const charSlots = spec.characters.filter((ch) => !fixedCardChars.has(ch));
  const blocked = new Set([...fixedCardChars, ...charSlots]);
  const freeCount = 5 - fixedCards.length - charSlots.length;
  if (freeCount < 0) throw new DeckSearchError("카드와 캐릭터를 합쳐 5개까지 고정할 수 있어요.");
  const minEff = spec.minEffectiveSkill && spec.minEffectiveSkill > 0 ? spec.minEffectiveSkill : null;

  const pool = dropDominated(ctx.pool);
  const freePool = pool.filter((c) => !blocked.has(c.characterId));
  const charPool = new Map(
    charSlots.map((ch) => {
      const own = pool.filter((c) => c.characterId === ch);
      return [ch, own.length ? own : dropDominated(ctx.allCards.filter((c) => c.characterId === ch))] as const;
    }),
  );
  for (const [ch, list] of charPool) {
    if (list.length === 0) throw new DeckSearchError(`고정한 캐릭터(${ch})의 보유 카드가 없어요.`);
  }
  const freeChars = new Set(freePool.map((c) => c.characterId)).size;
  if (freeChars < freeCount) {
    throw new DeckSearchError(
      blocked.size > 0
        ? `고정한 카드·캐릭터 말고 다른 캐릭터의 카드가 ${freeCount}명 더 필요해요. 지금은 ${freeChars}명이에요.`
        : `같은 캐릭터는 한 덱에 한 장만 넣을 수 있어서, 서로 다른 캐릭터의 카드가 5명 이상 필요해요. 지금은 ${freeChars}명이에요.`,
    );
  }

  // ---- 덱 평가 (리더 자리 정리 포함) ----
  const detailOf = (order: CardDetail[]) => deckDetailOf(ctx, order);
  let bestEffSeen = 0;
  const evaluate = (deck: CardDetail[]): { detail: DeckDetail; score: number; ok: boolean; eff: number } | null => {
    let order = [...deck];
    const leaderIdx =
      spec.leader !== null
        ? order.findIndex((c) => c.cardId === spec.leader)
        : spec.leaderCharacter !== null
          ? order.findIndex((c) => c.characterId === spec.leaderCharacter)
          : -1;
    if (leaderIdx > 0) [order[0], order[leaderIdx]] = [order[leaderIdx], order[0]];
    let detail = detailOf(order);
    if (leaderIdx < 0) {
      // 리더를 정하지 않았으면 스킬 효과가 가장 큰 카드를 리더로
      let best = 0;
      detail.cards.forEach((c, i) => {
        if (c.skill.scoreUp > detail.cards[best].skill.scoreUp) best = i;
      });
      if (best !== 0) {
        order = [...order];
        [order[0], order[best]] = [order[best], order[0]];
        detail = detailOf(order);
      }
    }
    const score = ctx.score(detail);
    const eff = effectiveOf(detail);
    if (eff > bestEffSeen) bestEffSeen = eff;
    const ok = minEff === null || eff >= minEff - 1e-9;
    return Number.isFinite(score) ? { detail, score, ok, eff } : null;
  };
  // 실효 스킬 기준을 못 채운 덱은 아주 낮게 매기되, 실효 스킬이 높을수록 조금씩 높게 매겨서
  // 탐색이 기준을 채우는 쪽으로 움직이게 함 (기준을 채운 덱은 항상 그보다 높음)
  const UNMET = -1e12;
  const objectiveOf = (r: { score: number; ok: boolean; eff: number }) => (r.ok ? r.score : UNMET + r.eff * 1e6 + r.score);

  // deck 배열: [고정 카드..., 캐릭터 고정 칸..., 자유 칸...]
  const nFixed = fixedCards.length;
  const nChar = charSlots.length;
  const keyOf = (deck: CardDetail[]) =>
    deck
      .map((c) => c.cardId)
      .sort((a, b) => a - b)
      .join(",");
  const found = new Map<string, { deck: CardDetail[]; score: number; ok: boolean; obj: number }>();
  const record = (deck: CardDetail[]): number => {
    const key = keyOf(deck);
    const hit = found.get(key);
    if (hit) return hit.obj;
    const r = evaluate(deck);
    const entry = r
      ? { deck, score: r.score, ok: r.ok, obj: objectiveOf(r) }
      : { deck, score: -Infinity, ok: false, obj: -Infinity };
    found.set(key, entry);
    return entry.obj;
  };

  /** 한 장·두 장씩 바꿔 가며 점수가 오르는 동안 계속 바꿈. allow가 있으면 그 조건에 맞는 카드로만 바꿈. 마지막 덱을 돌려줌 */
  const climb = (start: CardDetail[], allow?: (c: CardDetail) => boolean): CardDetail[] => {
    let deck = start;
    let best = record(deck);
    while (Date.now() < deadline) {
      let improved = false;
      // 자리마다 바꿔 본 후보와 점수 (이번 바퀴에 덱이 안 바뀌었을 때 두 장 바꾸기에 씀)
      const alts: { c: CardDetail; s: number }[][] = [];
      for (let i = nFixed; i < 5; i++) {
        const isCharSlot = i < nFixed + nChar;
        const candidates = isCharSlot ? charPool.get(charSlots[i - nFixed])! : freePool;
        const used = new Set(deck.filter((_, j) => j !== i).map((c) => c.characterId));
        alts[i] = [];
        for (const c of candidates) {
          if (c === deck[i] || (!isCharSlot && used.has(c.characterId)) || (allow && !allow(c))) continue;
          const next = [...deck];
          next[i] = c;
          const s = record(next);
          if (s > best + 1e-9) {
            best = s;
            deck = next;
            improved = true;
          } else if (!improved) {
            alts[i].push({ c, s });
          }
        }
      }
      if (improved) continue;

      // 한 장씩 바꿔서는 더 오르지 않음 → 두 자리를 함께 바꿔 봄.
      // 리더가 바뀌는 조합처럼 한 장씩은 손해지만 같이 바꾸면 이득인 경우가 있어서,
      // 자리마다 점수가 가장 덜 떨어진 후보 몇 장끼리 짝지어 본다.
      const tops = alts.map((list) => (list ?? []).sort((a, b) => b.s - a.s).slice(0, PAIR_CANDIDATES).map((x) => x.c));
      pairs: for (let i = nFixed; i < 5; i++) {
        for (let j = i + 1; j < 5; j++) {
          for (const ci of tops[i] ?? []) {
            for (const cj of tops[j] ?? []) {
              if (ci.characterId === cj.characterId) continue;
              const next = [...deck];
              next[i] = ci;
              next[j] = cj;
              const s = record(next);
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

  // ---- 시작 덱: 여러 기준으로 정렬해 상위 카드부터 채움 ----
  const P = (c: CardDetail) => maxOf(c.power);
  const B = (c: CardDetail) => maxOf(c.eventBonus);
  const S = (c: CardDetail) => maxOf(c.skill);
  const orders: ((a: CardDetail, b: CardDetail) => number)[] = [
    (a, b) => B(b) - B(a) || P(b) - P(a),
    (a, b) => P(b) - P(a),
    (a, b) => S(b) - S(a) || P(b) - P(a),
    (a, b) => B(b) * 2e5 + P(b) - (B(a) * 2e5 + P(a)),
  ];
  for (const order of orders) {
    const sortedFree = [...freePool].sort(order);
    const charPicks = charSlots.map((ch) => [...charPool.get(ch)!].sort(order)[0]);
    for (let offset = 0; offset < 6 && Date.now() < deadline; offset++) {
      const deck = [...fixedCards, ...charPicks];
      const used = new Set(deck.map((c) => c.characterId));
      for (const c of sortedFree.slice(offset)) {
        if (deck.length === 5) break;
        if (!used.has(c.characterId)) {
          deck.push(c);
          used.add(c.characterId);
        }
      }
      if (deck.length === 5) climb(deck);
    }
  }

  // ---- 같은 속성·같은 유닛으로 맞춘 시작 덱 ----
  // 5장이 모두 같은 속성(또는 유닛)이면 에어리어 아이템 보너스가 커지는데, 한 장씩 바꿔서는 마지막 한 장을 맞출 때까지
  // 이득이 없어서 찾기 어렵다. 그래서 속성·유닛마다 그 카드들로만 덱을 채우고 올라간 뒤, 다시 제한 없이 올라간다.
  const groups: ((c: CardDetail) => boolean)[] = [
    ...Array.from(new Set(freePool.map((c) => c.attr))).map((a) => (c: CardDetail) => c.attr === a),
    ...Array.from(new Set(freePool.flatMap((c) => c.units))).map((u) => (c: CardDetail) => c.units.includes(u)),
  ];
  for (const inGroup of groups) {
    for (const order of [orders[3]]) {
      if (Date.now() >= deadline) break;
      const deck = [
        ...fixedCards,
        ...charSlots.map((ch) => {
          const list = [...charPool.get(ch)!].sort(order);
          return list.find(inGroup) ?? list[0];
        }),
      ];
      const used = new Set(deck.map((c) => c.characterId));
      for (const c of freePool.filter(inGroup).sort(order)) {
        if (deck.length === 5) break;
        if (!used.has(c.characterId)) {
          deck.push(c);
          used.add(c.characterId);
        }
      }
      if (deck.length === 5) climb(climb(deck, inGroup));
    }
  }

  const ranked = [...found.values()].filter((f) => f.ok && f.score > -Infinity).sort((a, b) => b.score - a.score);
  if (ranked.length === 0) {
    if (minEff !== null) {
      const best = Math.floor(bestEffSeen * 10) / 10;
      throw new DeckSearchError(
        `실효 스킬 ${minEff}% 이상인 덱을 찾지 못했어요. 지금 조건으로 만들 수 있는 가장 높은 실효 스킬은 약 ${best}%예요. 기준을 낮추거나 고정한 카드·캐릭터를 바꿔 보세요.`,
      );
    }
    throw new DeckSearchError("조건에 맞는 덱을 찾지 못했어요.");
  }
  return ranked.slice(0, limit).map(({ deck, score }) => Object.assign(evaluate(deck)!.detail, { score }));
}

