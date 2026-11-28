// 덱 편성 도우미의 이벤트 선택용 목록 (서버 전용)
import "server-only";
import type { Attr, CardView, Rarity, Unit } from "./master";
import { getMasterFile } from "./recommend";
import type { Region } from "./region";

export type EventStatus = "past" | "current" | "future";

/** 월드 링크 챕터 (챕터마다 주인공 캐릭터가 있음) */
export interface WorldBloomChapter {
  characterId: number;
  chapterNo: number;
  startAt: number;
  endAt: number;
}

export interface EventOption {
  id: number;
  name: string;
  eventType: string;
  startAt: number;
  aggregateAt: number;
  status: EventStatus;
  bonusAttr: Attr | null;
  bonusCharacters: { characterId: number; unit: Unit; color: string }[];
  /** 월드 링크: 캐릭터 챕터 목록 (챕터 순) */
  chapters: WorldBloomChapter[];
  /** 월드 링크 파이널 (특정 캐릭터 챕터가 없음) */
  finale: boolean;
  /** 이 이벤트의 신규 카드(픽업 등) 중 아직 출시 전인 카드. 덱 편성에서 "가졌다고 치고" 계산할 때 씀 */
  newCards: CardView[];
}

interface RawEvent {
  id: number;
  name: string;
  eventType: string;
  startAt: number;
  aggregateAt: number;
  closedAt: number;
}
interface RawDeckBonus {
  eventId: number;
  gameCharacterUnitId?: number;
  cardAttr?: Attr;
}
interface RawCharacterUnit {
  id: number;
  gameCharacterId: number;
  unit: Unit;
  colorCode: string;
}
interface RawWorldBloom {
  eventId: number;
  gameCharacterId?: number;
  worldBloomChapterType: string;
  chapterNo: number;
  chapterStartAt: number;
  chapterEndAt: number;
}
interface RawEventCard {
  eventId: number;
  cardId: number;
}
interface RawCard {
  id: number;
  characterId: number;
  cardRarityType: Rarity;
  attr: Attr;
  supportUnit: Unit | "none";
  prefix: string;
  assetbundleName: string;
  releaseAt: number;
}
interface RawCharacter {
  id: number;
  unit: Unit;
}

// 카드 썸네일 주소 (lib/master.ts와 같은 규칙: GitHub Pages로 화면만 올릴 때는 API 서버의 /api/thumb)
const THUMB_BASE = `${(process.env.NEXT_PUBLIC_API_BASE ?? "").replace(/\/+$/, "")}/api/thumb`;

export async function getEventOptions(region: Region = "kr"): Promise<EventOption[]> {
  const [events, bonuses, charUnits, worldBlooms, koEvents, eventCards, cards, characters, koCards] = await Promise.all([
    getMasterFile<RawEvent>("events", region),
    getMasterFile<RawDeckBonus>("eventDeckBonuses", region),
    getMasterFile<RawCharacterUnit>("gameCharacterUnits", region),
    getMasterFile<RawWorldBloom>("worldBlooms", region),
    // 일본 서버도 한국판에 있는 이벤트는 한국어 이름으로
    region === "kr" ? Promise.resolve([] as RawEvent[]) : getMasterFile<RawEvent>("events"),
    getMasterFile<RawEventCard>("eventCards", region),
    getMasterFile<RawCard>("cards", region),
    getMasterFile<RawCharacter>("gameCharacters", region),
    // 일본 서버도 한국판에 있는 카드는 한국어 이름으로
    region === "kr" ? Promise.resolve([] as RawCard[]) : getMasterFile<RawCard>("cards"),
  ]);
  const koName = new Map(koEvents.map((e) => [e.id, e.name]));
  const koTitle = new Map(koCards.map((c) => [c.id, c.prefix]));
  const now = Date.now();
  const charUnitById = new Map(charUnits.map((cu) => [cu.id, cu]));
  const charUnitId = new Map(charUnits.map((cu) => [`${cu.gameCharacterId}:${cu.unit}`, cu.id]));
  const charUnit = new Map(characters.map((c) => [c.id, c.unit]));
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const bonusesByEvent = new Map<number, RawDeckBonus[]>();
  for (const b of bonuses) bonusesByEvent.set(b.eventId, [...(bonusesByEvent.get(b.eventId) ?? []), b]);
  const bloomsByEvent = new Map<number, RawWorldBloom[]>();
  for (const w of worldBlooms) bloomsByEvent.set(w.eventId, [...(bloomsByEvent.get(w.eventId) ?? []), w]);
  const cardsByEvent = new Map<number, number[]>();
  for (const ec of eventCards) cardsByEvent.set(ec.eventId, [...(cardsByEvent.get(ec.eventId) ?? []), ec.cardId]);

  /** 카드 화면 정보 (lib/master.ts의 카드 목록과 같은 형식) */
  const toView = (c: RawCard): CardView => {
    const ownUnit = charUnit.get(c.characterId) ?? "piapro";
    // 버추얼 싱어 카드는 서포트 유닛이 곧 소속 유닛
    const unit = ownUnit === "piapro" && c.supportUnit !== "none" ? c.supportUnit : ownUnit;
    const canTrain = c.cardRarityType === "rarity_3" || c.cardRarityType === "rarity_4";
    return {
      id: c.id,
      characterId: c.characterId,
      title: koTitle.get(c.id) ?? c.prefix,
      rarity: c.cardRarityType,
      attr: c.attr,
      characterUnitId: charUnitId.get(`${c.characterId}:${unit}`) ?? -1,
      unit,
      releaseAt: c.releaseAt,
      thumbNormal: `${THUMB_BASE}/${c.assetbundleName}_normal.webp`,
      thumbTrained: canTrain ? `${THUMB_BASE}/${c.assetbundleName}_after_training.webp` : null,
      eventBonus: 0,
    };
  };

  return events.map((e) => {
    const list = bonusesByEvent.get(e.id) ?? [];
    const attr = list.find((b) => b.cardAttr && b.gameCharacterUnitId === undefined)?.cardAttr ?? null;
    const charUnitIds = Array.from(
      new Set(
        list
          .filter((b) => b.gameCharacterUnitId !== undefined && b.cardAttr === undefined)
          .map((b) => b.gameCharacterUnitId as number),
      ),
    );
    const blooms = bloomsByEvent.get(e.id) ?? [];
    const status: EventStatus = e.closedAt < now ? "past" : e.startAt > now ? "future" : "current";
    // 아직 끝나지 않은 이벤트의 신규 카드 중 출시 전인 것 (출시된 카드는 보유 카드 화면에서 체크하면 됨)
    const newCards =
      status === "past"
        ? []
        : (cardsByEvent.get(e.id) ?? [])
            .map((id) => cardById.get(id))
            .filter((c): c is RawCard => Boolean(c) && c!.releaseAt > now)
            .map(toView);
    return {
      id: e.id,
      name: koName.get(e.id) ?? e.name,
      eventType: e.eventType,
      startAt: e.startAt,
      aggregateAt: e.aggregateAt,
      status,
      bonusAttr: attr,
      bonusCharacters: charUnitIds
        .map((id) => charUnitById.get(id))
        .filter((cu): cu is RawCharacterUnit => Boolean(cu))
        .map((cu) => ({ characterId: cu.gameCharacterId, unit: cu.unit, color: cu.colorCode })),
      chapters: blooms
        .filter((w) => w.gameCharacterId !== undefined)
        .sort((a, b) => a.chapterNo - b.chapterNo)
        .map((w) => ({ characterId: w.gameCharacterId!, chapterNo: w.chapterNo, startAt: w.chapterStartAt, endAt: w.chapterEndAt })),
      finale: blooms.some((w) => w.worldBloomChapterType === "finale"),
      newCards,
    };
  });
}
