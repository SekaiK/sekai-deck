"use client";
// 저장한 덱: 이 브라우저(localStorage)에 서버(한국·일본)별로 보관
import { useCallback, useEffect, useState } from "react";
import type { OwnedCard } from "@/lib/presets";
import type { Region } from "@/lib/region";

/** 저장할 때 계산한 값 (참고용. 비교할 때는 지금 조건으로 다시 계산함) */
export interface DeckStats {
  eventPoint: number;
  liveScore: number;
  power: number;
  eventBonus: number;
  effectiveSkill: number;
}

export interface SavedDeck {
  id: string;
  name: string;
  /** 카드 5장. 첫 카드가 리더 */
  cardIds: number[];
  createdAt: number;
  /** auto: 최적 덱 찾기 결과를 저장, manual: 직접 만든 덱 */
  origin: "auto" | "manual";
  /** 저장할 때의 조건 설명 (이벤트·곡·라이브) */
  context?: string;
  stats?: DeckStats;
  /** 덱에 든 출시 전 카드(가졌다고 친 카드)의 육성 상태. 보유 카드에 없을 때 비교 계산에 씀 */
  extraCards?: Record<number, OwnedCard>;
}

export const MAX_SAVED_DECKS = 30;
const storageKey = (region: Region) => `sekai-deck-kr:saved-decks:${region}`;

function isSavedDeck(v: unknown): v is SavedDeck {
  const d = v as SavedDeck;
  return (
    typeof d?.id === "string" &&
    typeof d.name === "string" &&
    Array.isArray(d.cardIds) &&
    d.cardIds.length === 5 &&
    d.cardIds.every((n) => Number.isInteger(n))
  );
}

export function useSavedDecks(region: Region) {
  const [decks, setDecks] = useState<SavedDeck[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey(region));
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      setDecks(Array.isArray(parsed) ? parsed.filter(isSavedDeck) : []);
    } catch {
      setDecks([]);
    }
    setLoaded(true);
  }, [region]);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey(region), JSON.stringify(decks));
    } catch {
      // 저장소를 못 쓰면 이 화면에서만 유지
    }
  }, [decks, loaded, region]);

  /** 저장. 가득 찼으면 null */
  const add = useCallback(
    (deck: Omit<SavedDeck, "id" | "createdAt">): SavedDeck | null => {
      if (decks.length >= MAX_SAVED_DECKS) return null;
      const saved: SavedDeck = {
        ...deck,
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
      };
      setDecks((list) => [saved, ...list]);
      return saved;
    },
    [decks.length],
  );
  const remove = useCallback((id: string) => setDecks((list) => list.filter((d) => d.id !== id)), []);
  const rename = useCallback(
    (id: string, name: string) => setDecks((list) => list.map((d) => (d.id === id ? { ...d, name } : d))),
    [],
  );
  /** 같은 카드·같은 리더로 이미 저장한 덱 */
  const findSame = useCallback(
    (cardIds: number[]) =>
      decks.find(
        (d) =>
          d.cardIds[0] === cardIds[0] &&
          [...d.cardIds].sort((a, b) => a - b).join() === [...cardIds].sort((a, b) => a - b).join(),
      ),
    [decks],
  );

  return { decks, loaded, add, remove, rename, findSame };
}
