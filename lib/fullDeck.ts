// 완덱 표: 유닛·속성마다 스킬(4레벨 기준)을 가장 높게 만들 수 있는 5장과, 캐릭터별 대체 카드 목록.
// 한국 서버 화면에서는 일본 서버에만 나온 카드도 넣고, 한국 출시 예상일(일본 출시 1년 뒤)을 함께 보여 준다.
// 일본 서버에 새 카드가 나오면 데이터 갱신(낮 12시·오후 3시·오후 8시) 때 표에 자동으로 들어간다.
import { load, THUMB_BASE, type Attr, type Unit } from "./master";
import type { Region } from "./region";

/** 표를 만드는 유닛 */
export const FULLDECK_UNITS: Unit[] = ["light_sound", "idol", "street", "theme_park", "school_refusal"];
export const FULLDECK_ATTRS: Attr[] = ["cute", "cool", "pure", "happy", "mysterious"];

/** 일본 → 한국 출시 간격 (최근 카드는 모두 정확히 1년 뒤) */
const KR_DELAY_MS = 365 * 24 * 60 * 60 * 1000;
/** 스킬 4레벨 */
const SKILL_INDEX = 3;
/** 덱 카드 수 */
const DECK_SIZE = 5;

export type FdKind = "normal" | "limited" | "worldlink";

export interface FdCard {
  id: number;
  characterId: number;
  title: string;
  thumbNormal: string;
  thumbTrained: string;
  /** 비교에 쓰는 스킬 값 (%) */
  value: number;
  /** 표에 적는 스킬 이름 (예: "퍼스업 130") */
  label: string;
  kind: FdKind;
  /** 이 서버에 이미 나온 카드인지 */
  released: boolean;
  /** 아직 안 나왔을 때 출시 (예상)일 */
  releaseAt: number;
}

/** 최대치 덱의 한 자리 */
export interface FdSlot {
  value: number;
  /** 자리가 정해졌을 때의 카드 */
  card: FdCard | null;
  /** 여러 캐릭터 중 골라도 같을 때: 후보 캐릭터 (card는 null) */
  choices: number[];
  label: string;
}

export interface FdRow {
  /** 캐릭터 번호, 버추얼 싱어 줄은 0 */
  characterId: number;
  cards: FdCard[];
}

export interface FdAttr {
  attr: Attr;
  /** 일본 카드까지 모두 썼을 때 최대치 */
  max: number;
  /** 이 서버에 이미 나온 카드만 썼을 때 최대치 */
  maxNow: number;
  slots: FdSlot[];
  rows: FdRow[];
}

export interface FdUnit {
  unit: Unit;
  name: string;
  attrs: FdAttr[];
}

export interface FullDeckData {
  region: Region;
  units: FdUnit[];
  characters: { id: number; name: string; color: string }[];
}

interface RawCard {
  id: number;
  characterId: number;
  cardRarityType: string;
  attr: Attr;
  supportUnit: Unit | "none";
  skillId: number;
  specialTrainingSkillId?: number;
  cardSupplyId: number;
  prefix: string;
  assetbundleName: string;
  releaseAt: number;
}

interface RawSkill {
  id: number;
  skillEffects: {
    skillEffectType: string;
    skillEffectDetails: { activateEffectValue: number }[];
    skillEnhance?: { skillEnhanceType: string; activateEffectValue: number; skillEnhanceCondition?: { unit: Unit } };
  }[];
}

interface RawCharacter {
  id: number;
  firstName?: string | null;
  givenName: string;
  unit: Unit;
}

/** 스킬 4레벨 값과 이름 (그 유닛 카드 5장으로만 짠 덱 기준) */
export function skillOf(skill: RawSkill, unit: Unit): { value: number; label: string } {
  const at = (e: RawSkill["skillEffects"][number]) => {
    const d = e.skillEffectDetails;
    return d[Math.min(SKILL_INDEX, d.length - 1)]?.activateEffectValue ?? 0;
  };
  const effects = skill.skillEffects;
  const has = (t: string) => effects.some((e) => e.skillEffectType === t);
  const maxOf = (t: string) => Math.max(0, ...effects.filter((e) => e.skillEffectType === t).map(at));
  const base = maxOf("score_up");

  // 블룸 페스티벌(특훈 후): 캐릭터 랭크에 따라 최대 +50%
  if (has("score_up_character_rank")) return { value: base + maxOf("score_up_character_rank"), label: "옵션 150/160" };
  // 블룸 페스티벌(특훈 전): 다른 멤버 스킬의 50%를 더함 → 같은 유닛 덱에서는 보통 150
  if (has("other_member_score_up_reference_rate")) return { value: 150, label: "옵션 150/160" };
  // 버추얼 싱어 블룸 페스티벌(특훈 전): 다른 유닛이 있어야 오름 → 한 유닛 덱에서는 기본값
  if (has("score_up_unit_count")) return { value: base, label: `스업 ${base}` };
  // 컬러풀 페스티벌: 라이프·유지 조건을 채웠을 때 최대
  if (has("score_up_condition_life")) {
    const v = maxOf("score_up_condition_life");
    return { value: v, label: `페스 ${v}` };
  }
  if (has("score_up_keep")) {
    const v = maxOf("score_up_keep");
    return { value: v, label: `페스 ${v}` };
  }
  // 버추얼 싱어 유닛 카드: 같은 유닛 멤버 1명마다 +10% (5명이면 +50%)
  const enhance = effects.find((e) => e.skillEnhance?.skillEnhanceType === "sub_unit_score_up")?.skillEnhance;
  if (enhance) {
    const v = enhance.skillEnhanceCondition?.unit === unit ? base + enhance.activateEffectValue * DECK_SIZE : base;
    return { value: v, label: enhance.skillEnhanceCondition?.unit === unit ? `조건 ${v}` : `스업 ${v}` };
  }
  if (has("judgment_up")) return { value: base, label: `판정 ${base}` };
  if (has("life_recovery")) return { value: base, label: `라이프 ${base}` };
  return { value: base, label: base >= 130 ? `퍼스업 ${base}` : `스업 ${base}` };
}

/** 최대치 덱: 캐릭터마다 가장 높은 카드 하나씩, 높은 순으로 5명 (경계에서 같은 값이면 '택' 자리) */
function bestSlots(rows: FdRow[], onlyReleased: boolean): { max: number; slots: FdSlot[] } {
  const best = new Map<number, FdCard>();
  for (const row of rows)
    for (const c of row.cards) {
      if (onlyReleased && !c.released) continue;
      const cur = best.get(c.characterId);
      // 값이 같으면 이미 나온 카드, 그다음 먼저 나온 카드
      if (
        !cur ||
        c.value > cur.value ||
        (c.value === cur.value && (Number(c.released) > Number(cur.released) || (c.released === cur.released && c.releaseAt < cur.releaseAt)))
      )
        best.set(c.characterId, c);
    }
  const sorted = [...best.values()].sort((a, b) => b.value - a.value || a.characterId - b.characterId);
  const top = sorted.slice(0, DECK_SIZE);
  const max = top.reduce((s, c) => s + c.value, 0);
  if (sorted.length <= DECK_SIZE) return { max, slots: top.map((c) => ({ value: c.value, card: c, choices: [], label: c.label })) };

  const edge = top[top.length - 1].value;
  const fixed = sorted.filter((c) => c.value > edge);
  const tied = sorted.filter((c) => c.value === edge);
  const left = DECK_SIZE - fixed.length;
  const slots: FdSlot[] = fixed.map((c) => ({ value: c.value, card: c, choices: [], label: c.label }));
  if (tied.length === left) {
    for (const c of tied) slots.push({ value: c.value, card: c, choices: [], label: c.label });
  } else {
    // 라벨은 후보 중 가장 흔한 것
    const labels = new Map<string, number>();
    for (const c of tied) labels.set(c.label, (labels.get(c.label) ?? 0) + 1);
    const label = [...labels.entries()].sort((a, b) => b[1] - a[1])[0][0];
    for (let i = 0; i < left; i++) slots.push({ value: edge, card: null, choices: tied.map((c) => c.characterId), label });
  }
  return { max, slots };
}

export async function getFullDeck(region: Region): Promise<FullDeckData> {
  const [jpCards, jpSkills, supplies, krCards, chars, charUnits, unitProfiles] = await Promise.all([
    load<RawCard[]>("cards", "jp"),
    load<RawSkill[]>("skills", "jp"),
    load<{ id: number; cardSupplyType: string }[]>("cardSupplies", "jp"),
    load<RawCard[]>("cards", "kr"),
    load<RawCharacter[]>("gameCharacters", "kr"),
    load<{ gameCharacterId: number; unit: Unit; colorCode: string }[]>("gameCharacterUnits", "kr"),
    load<{ unit: Unit; unitName: string }[]>("unitProfiles", "kr"),
  ]);
  const now = Date.now();
  const skillById = new Map(jpSkills.map((s) => [s.id, s]));
  const supplyById = new Map(supplies.map((s) => [s.id, s.cardSupplyType]));
  const krById = new Map(krCards.map((c) => [c.id, c]));
  const charById = new Map(chars.map((c) => [c.id, c]));

  const kindOf = (c: RawCard): FdKind => {
    const t = supplyById.get(c.cardSupplyId) ?? "normal";
    if (t === "normal") return "normal";
    if (t === "unit_event_limited") return "worldlink";
    return "limited";
  };

  const toCard = (c: RawCard, unit: Unit): FdCard | null => {
    const skills = [c.skillId, c.specialTrainingSkillId].filter((id): id is number => typeof id === "number");
    let best: { value: number; label: string } | null = null;
    for (const id of skills) {
      const s = skillById.get(id);
      if (!s) continue;
      const v = skillOf(s, unit);
      if (!best || v.value > best.value) best = v;
    }
    if (!best) return null;
    const kr = krById.get(c.id);
    const releaseAt = region === "jp" ? c.releaseAt : (kr?.releaseAt ?? c.releaseAt + KR_DELAY_MS);
    return {
      id: c.id,
      characterId: c.characterId,
      title: kr?.prefix ?? c.prefix,
      thumbNormal: `${THUMB_BASE}/${c.assetbundleName}_normal.webp`,
      thumbTrained: `${THUMB_BASE}/${c.assetbundleName}_after_training.webp`,
      value: best.value,
      label: best.label,
      kind: kindOf(c),
      released: releaseAt <= now,
      releaseAt,
    };
  };

  const sortCards = (a: FdCard, b: FdCard) =>
    b.value - a.value || Number(b.released) - Number(a.released) || a.releaseAt - b.releaseAt;

  const units: FdUnit[] = FULLDECK_UNITS.map((unit) => {
    const members = chars.filter((c) => c.unit === unit).map((c) => c.id);
    const attrs = FULLDECK_ATTRS.map((attr): FdAttr => {
      const pool = jpCards.filter(
        (c) =>
          c.cardRarityType === "rarity_4" &&
          c.attr === attr &&
          (members.includes(c.characterId) || (charById.get(c.characterId)?.unit === "piapro" && c.supportUnit === unit)),
      );
      const cards = pool.map((c) => toCard(c, unit)).filter((c): c is FdCard => c !== null);
      const rows: FdRow[] = [
        ...members.map((id) => ({ characterId: id, cards: cards.filter((c) => c.characterId === id).sort(sortCards) })),
        { characterId: 0, cards: cards.filter((c) => !members.includes(c.characterId)).sort(sortCards) },
      ];
      const all = bestSlots(rows, false);
      const nowBest = bestSlots(rows, true);
      return { attr, max: all.max, maxNow: nowBest.max, slots: all.slots, rows };
    });
    return { unit, name: unitProfiles.find((u) => u.unit === unit)?.unitName ?? unit, attrs };
  });

  const colorOf = (id: number) => {
    const c = charById.get(id);
    return charUnits.find((cu) => cu.gameCharacterId === id && cu.unit === c?.unit)?.colorCode ?? "#888888";
  };
  return {
    region,
    units,
    characters: chars.map((c) => ({ id: c.id, name: c.givenName.trim(), color: colorOf(c.id) })),
  };
}
