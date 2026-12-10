"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { EventOption, EventStatus } from "@/lib/events";
import type { Attr, CardView, MasterSnapshot, Rarity } from "@/lib/master";
import { emptyGrowth, type OwnedCard } from "@/lib/presets";
import type { DeckEvaluation, LiveKind, RecommendInput, RecommendResult, ResultDeck } from "@/lib/recommendCore";
import { regionHref, regionOfPath } from "@/lib/region";
import type { SongOption } from "@/lib/songs";
import { deckFoundKey } from "../StartSteps";
import Term from "../Term";
import { usePresets } from "../usePresets";
import CardPicker from "./CardPicker";
import DeckCompare, { statsOf } from "./DeckCompare";
import { effectiveSkill, fmtSkill } from "./deckUtil";
import { MAX_SAVED_DECKS, useSavedDecks, type SavedDeck } from "./useSavedDecks";
import "./fixedCards.css";
import "./pickups.css";
import "./teammates.css";

/** 공방 랜덤 곡 (서버의 RANDOM_MUSIC_ID와 같은 값) */
const RANDOM_SONG = -1;
/** 서버 API로 계산할 때 응답을 기다리는 최대 시간 (네트워크 문제로 응답이 없을 때를 대비) */
const REQUEST_TIMEOUT_MS = 100_000;
/** 멀티 라이브 팀원 입력을 이 브라우저에 저장하는 이름 */
const TEAM_KEY = "sekai-deck-kr:teammates";
/** 덱 편성 화면의 자세한 설정을 펼쳐 두었는지 */
const ADV_KEY = "sekai-deck-kr:deck-advanced";

const RARITY_LABEL: Record<Rarity, string> = {
  rarity_4: "★4",
  rarity_birthday: "생일",
  rarity_3: "★3",
  rarity_2: "★2",
  rarity_1: "★1",
};
const ATTR_LABEL: Record<Attr, string> = {
  cute: "큐트",
  cool: "쿨",
  pure: "퓨어",
  happy: "해피",
  mysterious: "미스테리어스",
};
const EVENT_TYPE_LABEL: Record<string, string> = {
  marathon: "마라톤",
  cheerful_carnival: "치어풀 카니발",
  world_bloom: "월드 링크",
};
const STATUS_LABEL: Record<EventStatus, string> = { current: "현재", future: "미래", past: "과거" };
const STATUS_ORDER: EventStatus[] = ["current", "future", "past"];
const RESULT_LIVE_LABEL: Record<RecommendResult["liveType"], string> = {
  multi: "멀티 라이브",
  solo: "솔로 라이브",
  auto: "오토 라이브",
  cheerful: "치어풀 라이브",
};
const DIFFICULTIES = ["easy", "normal", "hard", "expert", "master", "append"];
const DEFAULT_SONG = 74; // 혼자 놀이 엔비

const dateFmt = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "Asia/Seoul",
});
const shortDate = new Intl.DateTimeFormat("ko-KR", {
  year: "2-digit",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Seoul",
});

type Songs = { efficient: SongOption[]; all: SongOption[] };
/** 팀원 입력 칸 (입력 중인 글자 그대로) */
type TeamInput = { power: string; skill: string };
const emptyTeam = (): TeamInput[] => Array.from({ length: 4 }, () => ({ power: "", skill: "" }));

/** 146 → "2분 26초" */
function formatTime(sec: number) {
  const s = Math.round(sec);
  return s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`;
}

/** 출시 전 카드를 "가졌다고 치고" 계산할 때의 기본값 (막 뽑은 상태) */
const newPull = (card: CardView): OwnedCard => ({
  trained: card.thumbTrained !== null,
  masterRank: 0,
  skillLevel: 1,
  canvas: false,
  storyFirst: true,
  storySecond: true,
});

/**
 * 덱 계산: 브라우저에서 바로 계산 (사이트에 함께 올린 게임 데이터 사용).
 * 사이트에 계산용 데이터가 없으면(계산 서버에서 화면을 직접 열었을 때 등) 서버 API로 계산.
 */
async function computeDecks(input: RecommendInput): Promise<RecommendResult> {
  const { recommendInBrowser, ClientDataMissing } = await import("@/lib/recommendClient");
  try {
    return await recommendInBrowser(input);
  } catch (e) {
    if (!(e instanceof ClientDataMissing)) throw e;
  }
  const res = await fetch("/api/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    // 응답이 오지 않으면 무한히 기다리지 않도록
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "덱을 계산하지 못했습니다.");
  return data as RecommendResult;
}

type Saved = {
  result: RecommendResult;
  presetName: string;
  at: number;
  fixed: number[];
  leader: number | null;
  /** 고정한 캐릭터와 리더로 고정한 캐릭터 */
  chars: number[];
  leaderChar: number | null;
  /** 가졌다고 치고 계산한 출시 전 카드 */
  assumed: number[];
  /** 그 카드들의 육성 상태 (덱 저장용) */
  assumedCards?: Record<number, OwnedCard>;
};

const MAX_FIXED = 5;

export default function DeckHelper({
  snapshot,
  songs,
  events,
}: {
  snapshot: MasterSnapshot;
  songs: Songs;
  events: EventOption[];
}) {
  const { cards, characters, units } = snapshot;
  const { ready, presets, active, selectPreset } = usePresets();
  const region = regionOfPath(usePathname());
  const href = (p: string) => regionHref(region, p);
  const savedDecks = useSavedDecks(region);
  // 출시된 카드 + 아직 끝나지 않은 이벤트의 출시 전 신규 카드
  const cardById = useMemo(
    () => new Map([...cards, ...events.flatMap((e) => e.newCards ?? [])].map((c) => [c.id, c])),
    [cards, events],
  );
  const charName = useMemo(() => new Map(characters.map((c) => [c.id, c.name])), [characters]);
  const songTitle = useMemo(
    () => new Map([...songs.all.map((s) => [s.id, s.title] as const), [RANDOM_SONG, "랜덤 곡(공방)"] as const]),
    [songs],
  );

  // 이벤트를 현재/미래/과거로 나눔 (미래는 가까운 순, 과거는 최근 순)
  const grouped = useMemo(() => {
    const g: Record<EventStatus, EventOption[]> = { current: [], future: [], past: [] };
    for (const e of events) g[e.status].push(e);
    g.future.sort((a, b) => a.startAt - b.startAt);
    g.past.sort((a, b) => b.startAt - a.startAt);
    return g;
  }, [events]);
  const eventById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const initial = grouped.current[0] ?? grouped.future[0] ?? grouped.past[0];

  const [tab, setTab] = useState<EventStatus>(initial?.status ?? "current");
  const [eventId, setEventId] = useState<number | undefined>(initial?.id);
  const [liveType, setLiveType] = useState<LiveKind>("multi");
  const [musicId, setMusicId] = useState(
    songs.all.some((s) => s.id === DEFAULT_SONG) ? DEFAULT_SONG : songs.all[0]?.id ?? DEFAULT_SONG,
  );
  const selectedSong = songs.all.find((s) => s.id === musicId);
  const [difficulty, setDifficulty] = useState("expert");
  // 실효 스킬 최소 기준 (비우면 기준 없음)
  const [minSkill, setMinSkill] = useState("");
  const minSkillValue = Number(minSkill);
  const minEffectiveSkill = minSkill !== "" && Number.isFinite(minSkillValue) && minSkillValue > 0 ? minSkillValue : null;
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [saved, setSaved] = useState<Record<number, Saved>>({});
  // 꼭 넣을 카드와 리더로 고정할 카드
  const [fixed, setFixed] = useState<number[]>([]);
  const [fixedLeader, setFixedLeader] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  // 카드 대신 캐릭터만 고정 (그 캐릭터의 가장 좋은 카드를 골라 줌)
  const [fixedChars, setFixedChars] = useState<number[]>([]);
  const [fixedLeaderChar, setFixedLeaderChar] = useState<number | null>(null);
  // 월드 링크: 이벤트별로 고른 챕터 캐릭터
  const [chapterByEvent, setChapterByEvent] = useState<Record<number, number>>({});
  // 출시 전 신규 카드 중 "가졌다고 치고" 계산할 카드 (보유 카드에는 저장하지 않음)
  const [assumed, setAssumed] = useState<Record<number, OwnedCard>>({});
  // 자세한 설정 펼침 여부 (이 브라우저에 기억)
  const [advanced, setAdvancedState] = useState(false);
  useEffect(() => {
    try {
      setAdvancedState(localStorage.getItem(ADV_KEY) === "1");
    } catch {
      // 기본은 접힘
    }
  }, []);
  const setAdvanced = (open: boolean) => {
    setAdvancedState(open);
    try {
      localStorage.setItem(ADV_KEY, open ? "1" : "0");
    } catch {
      // 무시
    }
  };
  // 멀티 라이브 팀원 4명 (비워 두면 내 덱과 같다고 봄). 이 브라우저에 저장
  const [team, setTeam] = useState<TeamInput[]>(emptyTeam);
  const [teamLoaded, setTeamLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(TEAM_KEY);
      const parsed = raw ? (JSON.parse(raw) as TeamInput[]) : null;
      if (Array.isArray(parsed) && parsed.length === 4) {
        setTeam(parsed.map((t) => ({ power: String(t?.power ?? ""), skill: String(t?.skill ?? "") })));
      }
    } catch {
      // 저장소를 못 쓰면 빈 칸으로
    }
    setTeamLoaded(true);
  }, []);
  useEffect(() => {
    if (!teamLoaded) return;
    try {
      localStorage.setItem(TEAM_KEY, JSON.stringify(team));
    } catch {
      // 무시
    }
  }, [team, teamLoaded]);
  const teammates = team
    .map((t) => ({ power: Number(t.power.replace(/,/g, "")), skill: Number(t.skill || 0) }))
    .filter((t) => Number.isFinite(t.power) && t.power > 0 && t.power <= 1_000_000 && Number.isFinite(t.skill) && t.skill >= 0 && t.skill <= 1000);
  const setTeamField = (i: number, key: keyof TeamInput, value: string) =>
    setTeam((list) => list.map((t, j) => (j === i ? { ...t, [key]: value } : t)));

  const event = eventId !== undefined ? eventById.get(eventId) : undefined;
  const isCheerful = event?.eventType === "cheerful_carnival";
  // 월드 링크 챕터: 고른 값 → 지금 진행 중인 챕터 → 첫 챕터
  const chapters = event?.chapters ?? [];
  const nowMs = Date.now();
  const defaultChapter = (chapters.find((c) => c.startAt <= nowMs && nowMs <= c.endAt) ?? chapters[0])?.characterId;
  const chapterChar = event ? chapterByEvent[event.id] ?? defaultChapter : undefined;

  // 출시일 기준: 고른 이벤트가 끝나기(집계) 전에 출시된 카드만 쓸 수 있음 (계산과 같은 기준)
  const cutoff = event?.aggregateAt ?? Infinity;
  const usable = (id: number) => (cardById.get(id)?.releaseAt ?? 0) <= cutoff;

  const owned = active?.cards ?? {};
  // 이 이벤트의 출시 전 신규 카드 중 가졌다고 친 카드
  const eventNewCards = event?.newCards ?? [];
  const assumedHere: Record<number, OwnedCard> = Object.fromEntries(
    eventNewCards.filter((c) => assumed[c.id]).map((c) => [c.id, assumed[c.id]]),
  );
  const assumedCount = Object.keys(assumedHere).length;
  // 계산에 쓰는 카드: 보유 카드 + 가졌다고 친 출시 전 카드
  const ownedPlus: Record<number, OwnedCard> = { ...owned, ...assumedHere };
  const ownedCount = Object.keys(owned).length;
  const usableCount = Object.keys(owned).filter((id) => usable(Number(id))).length;
  const rankCount = Object.keys(active?.characterRanks ?? {}).length;
  const skillUnset = Object.values(owned).filter((o) => o.skillLevel === undefined).length;
  const growthItems = Object.keys(active?.growth?.areaItems ?? {}).length;
  const growthGates = Object.keys(active?.growth?.gates ?? {}).length;
  const growthHonors = Object.keys(active?.growth?.honors ?? {}).length;
  // 프리셋을 바꿔 보유하지 않게 되었거나, 고른 이벤트 뒤에 나온 카드는 고정에서 뺌
  const fixedOwned = fixed.filter((id) => ownedPlus[id] && cardById.has(id) && usable(id));
  const leaderOwned = fixedLeader !== null && fixedOwned.includes(fixedLeader) ? fixedLeader : null;
  // 이 이벤트에서 쓸 수 있는 카드가 있는 캐릭터만, 카드를 고정한 캐릭터는 빼고
  const ownedCharIds = new Set(
    Object.keys(ownedPlus)
      .map(Number)
      .filter(usable)
      .map((id) => cardById.get(id)?.characterId),
  );
  const fixedCardChars = new Set(fixedOwned.map((id) => cardById.get(id)?.characterId));
  const charsOwned = fixedChars.filter((ch) => ownedCharIds.has(ch) && !fixedCardChars.has(ch));
  const leaderCharOwned = leaderOwned === null && fixedLeaderChar !== null && charsOwned.includes(fixedLeaderChar) ? fixedLeaderChar : null;
  const fixedTotal = fixedOwned.length + charsOwned.length;

  // 자세한 설정 중 지금 적용 중인 것 (접혀 있어도 알 수 있게)
  const advancedActive = [
    minEffectiveSkill !== null && `실효 스킬 ${fmtSkill(minEffectiveSkill)}% 이상`,
    fixedTotal > 0 && `고정 ${fixedTotal}개`,
    liveType === "multi" && teammates.length > 0 && `팀원 ${teammates.length}명`,
    assumedCount > 0 && `출시 전 카드 ${assumedCount}장`,
  ].filter((x): x is string => Boolean(x));

  // 이 이벤트에서 고를 수 있는 카드 (가졌다고 친 출시 전 카드 + 쓸 수 있는 보유 카드)
  const pickableCards = [...eventNewCards.filter((c) => assumedHere[c.id]), ...cards].filter(
    (c) => ownedPlus[c.id] && c.releaseAt <= cutoff,
  );

  /** 출시 전 카드 가정 켜기/끄기와 값 바꾸기 */
  const toggleAssumed = (card: CardView) =>
    setAssumed((m) => {
      const next = { ...m };
      if (next[card.id]) delete next[card.id];
      else next[card.id] = newPull(card);
      return next;
    });
  const setAssumedDetail = (id: number, patch: Partial<OwnedCard>) =>
    setAssumed((m) => (m[id] ? { ...m, [id]: { ...m[id], ...patch } } : m));

  /** 리더는 카드 하나 또는 캐릭터 하나만 */
  const setLeaderCard = (id: number | null) => {
    setFixedLeader(id);
    if (id !== null) setFixedLeaderChar(null);
  };
  const setLeaderChar = (ch: number | null) => {
    setFixedLeaderChar(ch);
    if (ch !== null) setFixedLeader(null);
  };
  const addFixedChar = (ch: number) => {
    if (fixedTotal >= MAX_FIXED || charsOwned.includes(ch)) return;
    setFixedChars([...charsOwned, ch]);
  };
  const removeFixedChar = (ch: number) => {
    setFixedChars(charsOwned.filter((x) => x !== ch));
    if (leaderCharOwned === ch) setFixedLeaderChar(null);
  };

  /** 카드 고정/해제. 같은 캐릭터 카드가 이미 고정돼 있으면 그 카드와 바꿈 */
  const toggleFixed = (id: number) => {
    const card = cardById.get(id);
    if (!card) return;
    if (fixedOwned.includes(id)) {
      setFixed(fixedOwned.filter((x) => x !== id));
      if (leaderOwned === id) setFixedLeader(null);
      return;
    }
    const sameChar = fixedOwned.find((x) => cardById.get(x)?.characterId === card.characterId);
    const next = fixedOwned.filter((x) => x !== sameChar);
    // 이 캐릭터를 캐릭터로 고정해 두었으면 카드 고정으로 바꿈 (리더였다면 이 카드가 리더)
    const charFixed = charsOwned.includes(card.characterId);
    if (!charFixed && sameChar === undefined && fixedTotal >= MAX_FIXED) return;
    if (sameChar !== undefined && leaderOwned === sameChar) setFixedLeader(null);
    if (charFixed) {
      setFixedChars(charsOwned.filter((x) => x !== card.characterId));
      if (leaderCharOwned === card.characterId) setLeaderCard(id);
    }
    setFixed([...next, id]);
  };

  const changeTab = (next: EventStatus) => {
    setTab(next);
    if (!event || event.status !== next) setEventId(grouped[next][0]?.id);
  };

  /** 지금 고른 계산 조건 (덱 찾기와 덱 비교에 함께 씀) */
  const conditionInput = () =>
    event && active
      ? {
          eventId: event.id,
          liveType,
          musicId,
          difficulty,
          characterRanks: active.characterRanks ?? {},
          growth: { ...emptyGrowth(), ...active.growth },
          worldBloomCharacterId: chapterChar ?? null,
          // 팀원 정보는 멀티(치어풀) 라이브에서만 보냄
          teammates: liveType === "multi" ? teammates : [],
          region,
        }
      : null;

  /** 결과 화면에 적는 조건 설명: 이벤트 · 곡 난이도 · 라이브 */
  const describe = (eventIdOf: number, song: number, diff: string, live: RecommendResult["liveType"], chapter?: number) =>
    [
      eventById.get(eventIdOf)?.name,
      `${songTitle.get(song) ?? `곡 ${song}`} ${diff.toUpperCase()}`,
      RESULT_LIVE_LABEL[live] + (chapter !== undefined ? ` (${charName.get(chapter)} 챕터)` : ""),
    ]
      .filter(Boolean)
      .join(" · ");

  /** 덱에 든 카드 중 보유하지 않고 가졌다고 친 출시 전 카드의 육성 상태 */
  const extraFor = (cardIds: number[]) => {
    const extra = Object.fromEntries(cardIds.filter((id) => !owned[id] && assumedHere[id]).map((id) => [id, assumedHere[id]]));
    return Object.keys(extra).length > 0 ? extra : undefined;
  };

  /** 최적 덱 결과의 덱 하나를 저장 */
  const saveResultDeck = (s: Saved, deck: ResultDeck, rank: number) => {
    const ids = deck.cards.map((c) => c.cardId);
    if (savedDecks.findSame(ids)) return;
    const ev = eventById.get(s.result.eventId);
    // 덱에 든 출시 전 카드(가졌다고 친 카드)는 그때의 육성 상태도 함께 저장
    const extra = ids.filter((id) => s.assumedCards?.[id]);
    savedDecks.add({
      name: `${ev?.name ?? "이벤트"} ${rank === 1 ? "최적 덱" : `${rank}위 덱`}`,
      cardIds: ids,
      origin: "auto",
      context: describe(s.result.eventId, s.result.musicId, s.result.difficulty, s.result.liveType, s.result.worldBloomCharacterId),
      stats: statsOf(deck),
      extraCards: extra.length > 0 ? Object.fromEntries(extra.map((id) => [id, s.assumedCards![id]])) : undefined,
    });
  };

  /** 저장한 덱들을 지금 조건으로 계산 (덱 비교) */
  const evaluateSaved = async (list: SavedDeck[]): Promise<DeckEvaluation[]> => {
    const base = conditionInput();
    if (!base) throw new Error("이벤트와 프리셋을 먼저 골라 주세요.");
    // 덱에 든 출시 전 카드는 저장할 때의 육성 상태로 (보유 카드에 있으면 보유 카드 값이 우선)
    const extra: Record<number, OwnedCard> = Object.assign({}, ...list.map((d) => d.extraCards ?? {}));
    const result = await computeDecks({
      ...base,
      cards: { ...extra, ...ownedPlus },
      evaluateDecks: list.map((d) => d.cardIds),
    });
    if (!result.evaluations) throw new Error("덱 비교를 계산하지 못했어요. 잠시 후 다시 시도해 주세요.");
    return result.evaluations;
  };

  const run = async () => {
    const base = conditionInput();
    if (!event || !active || !base) return;
    const id = event.id;
    setLoadingId(id);
    setErrors(({ [id]: _, ...rest }) => rest);
    try {
      const result = await computeDecks({
        ...base,
        cards: ownedPlus,
        fixedCardIds: fixedOwned,
        fixedLeaderId: leaderOwned,
        fixedCharacterIds: charsOwned,
        fixedLeaderCharacterId: leaderCharOwned,
        minEffectiveSkill,
      });
      setSaved((s) => ({
        ...s,
        [id]: {
          result,
          presetName: active.name,
          at: Date.now(),
          fixed: fixedOwned,
          leader: leaderOwned,
          chars: charsOwned,
          leaderChar: leaderCharOwned,
          assumed: Object.keys(assumedHere).map(Number),
          assumedCards: assumedHere,
        },
      }));
      // 메인 화면의 시작 단계에 "덱 찾기 완료"로 표시
      try {
        localStorage.setItem(deckFoundKey(region), "1");
      } catch {
        // 무시
      }
    } catch (e) {
      const err = e as Error;
      const timedOut = err.name === "TimeoutError" || err.name === "AbortError";
      setErrors((s) => ({
        ...s,
        [id]: timedOut
          ? "서버 응답이 너무 오래 걸려서 기다리기를 멈췄어요. 잠시 후 다시 시도해 주세요."
          : err.message,
      }));
    } finally {
      setLoadingId(null);
    }
  };

  if (!ready) return <main className="page" />;

  const computedIds = Object.keys(saved).map(Number);
  const current = event ? saved[event.id] : undefined;

  return (
    <main className="page">
      <header className="masthead">
        <h1>덱 편성 도우미</h1>
        <p className="sub">이벤트를 골라 그 이벤트에서 이벤트 포인트가 가장 높은 5장 조합을 찾습니다.</p>
      </header>

      {ownedCount < 5 ? (
        <section className="notice">
          <p>
            {active ? `"${active.name}" 프리셋에 체크한 카드가 ${ownedCount}장입니다. ` : ""}덱을 짜려면 5장 이상
            필요해요. 먼저 가진 카드를 체크해 주세요.
          </p>
          <Link href={href("/cards")} className="button-link">
            보유 카드 체크하러 가기
          </Link>
        </section>
      ) : (
        <>
          <section className="event-picker" aria-label="이벤트 선택">
            <div className="seg" role="tablist" aria-label="이벤트 구분">
              {STATUS_ORDER.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={tab === s}
                  aria-pressed={tab === s}
                  onClick={() => changeTab(s)}
                  disabled={grouped[s].length === 0}
                >
                  {STATUS_LABEL[s]} 이벤트 <span className="tab-count">{grouped[s].length}</span>
                </button>
              ))}
            </div>

            {tab !== "current" && grouped[tab].length > 0 && (
              <label className="field event-select">
                <span>{STATUS_LABEL[tab]} 이벤트 {grouped[tab].length}개</span>
                <select value={eventId} onChange={(e) => setEventId(Number(e.target.value))}>
                  {grouped[tab].map((e) => (
                    <option key={e.id} value={e.id}>
                      {shortDate.format(e.startAt)} {e.name} ({EVENT_TYPE_LABEL[e.eventType] ?? e.eventType})
                      {saved[e.id] ? " ✓" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {event ? (
              <EventCard event={event} charName={charName} units={units} />
            ) : (
              <p className="hint">이 구분에 해당하는 이벤트가 없습니다.</p>
            )}

            {event?.status === "future" && (
              <p className="hint">
                미래 이벤트는 예정 정보라 일정과 보너스가 바뀔 수 있어요.
                {eventNewCards.length === 0 && " 신규 카드 정보는 아직 없어요."}
              </p>
            )}

            {computedIds.length > 0 && (
              <div className="computed">
                <span>계산한 이벤트</span>
                {computedIds.map((id) => {
                  const e = eventById.get(id);
                  if (!e) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={id === eventId}
                      onClick={() => {
                        setTab(e.status);
                        setEventId(id);
                      }}
                    >
                      {e.name}
                      <small>{Math.round(saved[id].result.decks[0]?.eventPoint ?? 0).toLocaleString()}pt</small>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {event && (
            <>
              <section className="deck-options" aria-label="계산 조건">
                {presets.length > 1 && (
                  <label className="field">
                    <span>프리셋</span>
                    <select value={active?.id} onChange={(e) => selectPreset(e.target.value)}>
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name || "이름 없음"} ({Object.keys(p.cards).length}장)
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {chapters.length > 0 && (
                  <label className="field">
                    <span>월드 링크 챕터</span>
                    <select
                      value={chapterChar}
                      onChange={(e) => setChapterByEvent((m) => ({ ...m, [event.id]: Number(e.target.value) }))}
                    >
                      {chapters.map((c) => (
                        <option key={c.characterId} value={c.characterId}>
                          {c.chapterNo}장 {charName.get(c.characterId)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <fieldset className="field">
                  <legend>
                    <Term k="liveType" label="라이브" />
                  </legend>
                  <div className="seg">
                    {(["multi", "solo", "auto"] as LiveKind[]).map((k) => (
                      <button key={k} type="button" aria-pressed={liveType === k} onClick={() => setLiveType(k)}>
                        {k === "multi" && isCheerful ? "치어풀 라이브" : RESULT_LIVE_LABEL[k]}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <label className="field grow">
                  <span>곡</span>
                  <select value={musicId} onChange={(e) => setMusicId(Number(e.target.value))}>
                    <optgroup label="공방">
                      <option value={RANDOM_SONG}>랜덤 곡 (전체 곡 평균)</option>
                    </optgroup>
                    {songs.efficient.length > 0 && (
                      <optgroup label="효율곡">
                        {songs.efficient.map((s) => (
                          <option key={`e-${s.id}`} value={s.id}>
                            {s.title}
                            {!s.hasMeta && " (추정)"}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label={`전체 곡 ${songs.all.length}곡`}>
                      {songs.all
                        .filter((s) => !songs.efficient.some((e) => e.id === s.id))
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                            {!s.hasMeta && " (추정)"}
                          </option>
                        ))}
                    </optgroup>
                  </select>
                </label>

                <label className="field">
                  <span>난이도</span>
                  <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                    {DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {d.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>

                <button type="button" className="run" onClick={run} disabled={loadingId !== null}>
                  {loadingId === event.id ? "계산 중…" : current ? "다시 계산" : "최적 덱 찾기"}
                </button>
              </section>

              {/* 곡·챕터 관련 짧은 안내 */}
              {chapters.length > 0 && <p className="hint">월드 링크는 고른 챕터 기준으로 계산해요.</p>}
              {musicId === RANDOM_SONG && (
                <p className="hint warn-song">
                  <Term k="randomSong" />: 어떤 곡이 걸려도 평균적으로 가장 좋은 덱을 찾아요.
                  {liveType !== "multi" && " 공방이라면 라이브도 멀티로 맞춰 주세요."}
                </p>
              )}
              {selectedSong && !selectedSong.hasMeta && (
                <p className="hint warn-song">
                  「{selectedSong.title}」은 곡 데이터가 없어서 길이가 비슷한 곡으로 추정해요
                  {selectedSong.knownTime ? ` (곡 길이 ${formatTime(selectedSong.knownTime)})` : ""}.
                </p>
              )}

              {/* 무엇으로 계산하는지 한 줄 */}
              <p className="hint input-status">
                내 카드 {usableCount}장
                {usableCount < ownedCount && ` (이 이벤트 뒤에 나온 ${ownedCount - usableCount}장 제외)`}
                {assumedCount > 0 && ` + 출시 전 카드 ${assumedCount}장`}
                {" · "}
                <Term k="growth" />{" "}
                {rankCount + growthItems + growthGates + growthHonors === 0
                  ? "입력 안 함"
                  : active?.growth?.rough
                    ? "대충 입력함"
                    : "입력함"}
                {skillUnset > 0 && ` · 스킬 레벨 없는 카드 ${skillUnset}장은 1로 계산`}
                {" · "}
                <Link href={href("/cards")}>카드 수정</Link>
                {" · "}
                <Link href={href("/growth")}>내실 수정</Link>
              </p>

              {/* 자세한 설정: 처음 쓰는 사람은 몰라도 되는 것들 */}
              <div className="adv-bar">
                <button
                  type="button"
                  className="adv-toggle"
                  aria-expanded={advanced}
                  aria-controls="adv-panel"
                  onClick={() => setAdvanced(!advanced)}
                >
                  <span aria-hidden="true">{advanced ? "▾" : "▸"}</span> 자세한 설정
                  <small>실효 스킬 조건 · 카드 고정 · 팀원{eventNewCards.length > 0 ? " · 출시 전 카드" : ""}</small>
                </button>
                {advancedActive.length > 0 && (
                  <span className="adv-active">
                    적용 중: {advancedActive.join(", ")}
                  </span>
                )}
              </div>
              {!advanced && event.status === "future" && eventNewCards.length > 0 && assumedCount === 0 && (
                <p className="hint">
                  이 이벤트의 신규 카드를 뽑을 예정이면{" "}
                  <button type="button" className="link-btn" onClick={() => setAdvanced(true)}>
                    자세한 설정
                  </button>
                  에서 뽑았다고 치고 계산할 수 있어요.
                </p>
              )}

              {advanced && (
                <div id="adv-panel" className="adv-panel">
                  <label className="field min-skill">
                    <span>
                      <Term k="minEffectiveSkill" />
                    </span>
                    <span className="min-skill-input">
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step={1}
                        placeholder="제한 없음"
                        value={minSkill}
                        onChange={(e) => setMinSkill(e.target.value)}
                        aria-label="실효 스킬 최소 기준(%)"
                      />
                      %
                    </span>
                  </label>
                  {minEffectiveSkill !== null && (
                    <p className="hint">실효 스킬 {fmtSkill(minEffectiveSkill)}% 이상인 덱 중에서 가장 좋은 덱을 찾아요.</p>
                  )}

                {eventNewCards.length > 0 && (
                  <section className="pickups" aria-label="출시 전 신규 카드">
                    <h3>
                      <Term k="pickups" label="이 이벤트의 신규 카드 (출시 전)" />
                    </h3>
                    <p className="hint">뽑을 카드를 체크하면 뽑았다고 치고 계산해요.</p>
                    <ul className="pickup-list">
                      {eventNewCards.map((c) => {
                        const a = assumed[c.id];
                        return (
                          <li key={c.id} className={`pickup attr-border-${c.attr}${a ? " on" : ""}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={a?.trained && c.thumbTrained ? c.thumbTrained : c.thumbNormal}
                              alt=""
                              width={56}
                              height={56}
                              loading="lazy"
                            />
                            <label className="pickup-name">
                              <input type="checkbox" checked={Boolean(a)} onChange={() => toggleAssumed(c)} />{" "}
                              {charName.get(c.characterId)}
                              <small>
                                {RARITY_LABEL[c.rarity]} {c.title}
                              </small>
                            </label>
                            {a && (
                              <div className="pickup-opts">
                                {c.thumbTrained && (
                                  <label>
                                    <input
                                      type="checkbox"
                                      checked={a.trained}
                                      onChange={(e) => setAssumedDetail(c.id, { trained: e.target.checked })}
                                    />
                                    특훈
                                  </label>
                                )}
                                <label>
                                  마랭
                                  <select
                                    value={a.masterRank}
                                    onChange={(e) => setAssumedDetail(c.id, { masterRank: Number(e.target.value) })}
                                  >
                                    {[0, 1, 2, 3, 4, 5].map((n) => (
                                      <option key={n} value={n}>
                                        {n}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label>
                                  스킬
                                  <select
                                    value={a.skillLevel ?? 1}
                                    onChange={(e) => setAssumedDetail(c.id, { skillLevel: Number(e.target.value) })}
                                  >
                                    {[1, 2, 3, 4].map((n) => (
                                      <option key={n} value={n}>
                                        {n}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <div className="pickup-actions">
                      <button
                        type="button"
                        onClick={() =>
                          setAssumed((m) => {
                            const next = { ...m };
                            for (const c of eventNewCards) if (!next[c.id]) next[c.id] = newPull(c);
                            return next;
                          })
                        }
                      >
                        모두 체크
                      </button>
                      {assumedCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAssumed((m) => {
                              const next = { ...m };
                              for (const c of eventNewCards) delete next[c.id];
                              return next;
                            })
                          }
                        >
                          체크 해제
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {liveType === "multi" && (
                  <details className="team" open={teammates.length > 0}>
                    <summary>
                      <Term k="teammates" label={`팀원 정보 (${isCheerful ? "치어풀" : "멀티"} 라이브)`} />
                      <span className="team-count">
                        {teammates.length > 0 ? `${teammates.length}명 입력됨` : "입력하지 않으면 5명 모두 내 덱과 같다고 계산"}
                      </span>
                    </summary>
                    <p className="hint">팀원의 종합력과 실효 스킬을 넣어 주세요. 비운 칸은 내 덱과 같다고 계산해요.</p>
                    <div className="team-grid">
                      {team.map((t, i) => (
                        <fieldset key={i} className="team-row">
                          <legend>팀원 {i + 1}</legend>
                          <label>
                            종합력
                            <input
                              className="team-power"
                              inputMode="numeric"
                              placeholder="예: 250000"
                              value={t.power}
                              onChange={(e) => setTeamField(i, "power", e.target.value.replace(/[^\d,]/g, ""))}
                            />
                          </label>
                          <label>
                            실효 스킬
                            <input
                              className="team-skill"
                              inputMode="decimal"
                              placeholder="예: 200"
                              value={t.skill}
                              onChange={(e) => setTeamField(i, "skill", e.target.value.replace(/[^\d.]/g, ""))}
                            />
                            %
                          </label>
                        </fieldset>
                      ))}
                    </div>
                    <div className="team-actions">
                      <button type="button" onClick={() => setTeam(emptyTeam())}>
                        팀원 정보 비우기
                      </button>
                    </div>
                  </details>
                )}

                <section className="fixed-cards" aria-label="고정할 카드">
                  <div className="fixed-head">
                    <h3>
                      <Term k="fixedCards" label="고정할 카드·캐릭터" />
                    </h3>
                    <p className="hint">
                      최대 {MAX_FIXED}개까지, 하나는 리더로 정할 수 있어요. 캐릭터만 고르면 그 캐릭터의 가장 좋은 카드를 골라 줘요.
                    </p>
                  </div>
                  {fixedTotal > 0 && (
                    <ul className="fixed-list">
                      {fixedOwned.map((id) => {
                        const c = cardById.get(id)!;
                        return (
                          <li key={id} className={`fixed-chip attr-border-${c.attr}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={c.thumbTrained ?? c.thumbNormal} alt="" width={40} height={40} />
                            <span className="fixed-name">
                              {charName.get(c.characterId)}
                              <small>{c.title}</small>
                            </span>
                            <button
                              type="button"
                              className="fixed-leader"
                              aria-pressed={leaderOwned === id}
                              onClick={() => setLeaderCard(leaderOwned === id ? null : id)}
                            >
                              리더
                            </button>
                            <button
                              type="button"
                              className="fixed-remove"
                              aria-label={`${charName.get(c.characterId)} ${c.title} 고정 해제`}
                              onClick={() => toggleFixed(id)}
                            >
                              ✕
                            </button>
                          </li>
                        );
                      })}
                      {charsOwned.map((ch) => {
                        const character = characters.find((x) => x.id === ch);
                        return (
                          <li key={`c-${ch}`} className="fixed-chip fixed-char" style={{ "--char": character?.color } as CSSProperties}>
                            <span className="fixed-char-dot" aria-hidden="true" />
                            <span className="fixed-name">
                              {character?.name}
                              <small>캐릭터 고정 (가장 좋은 카드 자동)</small>
                            </span>
                            <button
                              type="button"
                              className="fixed-leader"
                              aria-pressed={leaderCharOwned === ch}
                              onClick={() => setLeaderChar(leaderCharOwned === ch ? null : ch)}
                            >
                              리더
                            </button>
                            <button
                              type="button"
                              className="fixed-remove"
                              aria-label={`${character?.name} 캐릭터 고정 해제`}
                              onClick={() => removeFixedChar(ch)}
                            >
                              ✕
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className="fixed-actions">
                    <button type="button" onClick={() => setPicking((p) => !p)} aria-expanded={picking}>
                      {picking ? "카드 고르기 닫기" : "+ 고정할 카드 고르기"}
                    </button>
                    <select
                      className="fixed-char-select"
                      value=""
                      aria-label="고정할 캐릭터"
                      disabled={fixedTotal >= MAX_FIXED}
                      onChange={(e) => {
                        if (e.target.value) addFixedChar(Number(e.target.value));
                      }}
                    >
                      <option value="">+ 캐릭터만 고정</option>
                      {units.map((u) => (
                        <optgroup key={u.unit} label={u.name}>
                          {characters
                            .filter((ch) => ch.unit === u.unit && ownedCharIds.has(ch.id))
                            .map((ch) => (
                              <option
                                key={ch.id}
                                value={ch.id}
                                disabled={charsOwned.includes(ch.id) || fixedCardChars.has(ch.id)}
                              >
                                {ch.name}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                    {fixedTotal > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFixed([]);
                          setFixedLeader(null);
                          setFixedChars([]);
                          setFixedLeaderChar(null);
                        }}
                      >
                        고정 모두 해제
                      </button>
                    )}
                  </div>
                  {picking && (
                    <CardPicker
                      cards={pickableCards}
                      characters={characters}
                      selected={fixedOwned}
                      full={fixedTotal >= MAX_FIXED}
                      onToggle={toggleFixed}
                    />
                  )}
                </section>
                </div>
              )}

              {loadingId === event.id && (
                <p className="hint">
                  카드 조합을 계산하고 있습니다. 처음 계산할 때는 게임 데이터(약 3~4MB)를 받느라 조금 더 걸려요.
                </p>
              )}
              {errors[event.id] && (
                <section className="notice error">
                  <p>{errors[event.id]}</p>
                </section>
              )}
              {current ? (
                <Results
                  saved={current}
                  cardById={cardById}
                  charName={charName}
                  songTitle={songTitle}
                  fixedNow={fixedOwned}
                  onToggleFixed={toggleFixed}
                  onSave={(deck, rank) => saveResultDeck(current, deck, rank)}
                  isSaved={(deck) => Boolean(savedDecks.findSame(deck.cards.map((c) => c.cardId)))}
                  saveFull={savedDecks.decks.length >= MAX_SAVED_DECKS}
                />
              ) : (
                loadingId !== event.id &&
                !errors[event.id] && (
                  <p className="hint">이 이벤트는 아직 계산하지 않았어요. 조건을 고르고 최적 덱 찾기를 눌러 주세요.</p>
                )
              )}

              {savedDecks.loaded && (
                <DeckCompare
                  saved={savedDecks.decks}
                  onAdd={savedDecks.add}
                  onRemove={savedDecks.remove}
                  onRename={savedDecks.rename}
                  cardById={cardById}
                  charName={charName}
                  characters={characters}
                  pickable={pickableCards}
                  extraFor={extraFor}
                  conditionLabel={`${describe(event.id, musicId, difficulty, isCheerful && liveType === "multi" ? "cheerful" : liveType, chapterChar)}${
                    liveType === "multi" && teammates.length > 0 ? ` · 팀원 ${teammates.length}명 입력` : ""
                  } · "${active?.name ?? ""}" 프리셋`}
                  conditionKey={JSON.stringify([conditionInput(), Object.keys(ownedPlus).length, active?.id])}
                  evaluate={evaluateSaved}
                />
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}

function EventCard({
  event,
  charName,
  units,
}: {
  event: EventOption;
  charName: Map<number, string>;
  units: { unit: string; name: string }[];
}) {
  return (
    <section className="event picked-event" aria-labelledby="picked-event-name">
      <div className="event-head">
        <span className="event-type">
          <span className={`status status-${event.status}`}>{STATUS_LABEL[event.status]}</span>
          {EVENT_TYPE_LABEL[event.eventType] ?? event.eventType} 이벤트
        </span>
        <h2 id="picked-event-name">{event.name}</h2>
        <p className="event-time">
          {dateFmt.format(event.startAt)} ~ {dateFmt.format(event.aggregateAt)}
        </p>
      </div>
      <div className="bonus">
        <p className="bonus-label">보너스 캐릭터</p>
        {event.bonusCharacters.length > 0 ? (
          <ul className="bonus-chars">
            {event.bonusCharacters.map((b) => {
              const vsSupport = b.characterId > 20 && b.unit !== "piapro";
              return (
                <li key={`${b.characterId}-${b.unit}`} style={{ "--char": b.color } as CSSProperties}>
                  {charName.get(b.characterId)}
                  {vsSupport && <small> ({units.find((u) => u.unit === b.unit)?.name})</small>}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="hint">보너스 정보가 없습니다.</p>
        )}
        {event.bonusAttr && (
          <p className="bonus-attr">
            보너스 속성 <span className={`attr-dot attr-${event.bonusAttr}`} aria-hidden="true" />
            <strong>{ATTR_LABEL[event.bonusAttr]}</strong>
          </p>
        )}
      </div>
    </section>
  );
}

function Results({
  saved,
  cardById,
  charName,
  songTitle,
  fixedNow,
  onToggleFixed,
  onSave,
  isSaved,
  saveFull,
}: {
  saved: Saved;
  cardById: Map<number, CardView>;
  charName: Map<number, string>;
  songTitle: Map<number, string>;
  fixedNow: number[];
  onToggleFixed: (id: number) => void;
  /** 덱 저장 (rank: 1위, 2위…) */
  onSave: (deck: ResultDeck, rank: number) => void;
  isSaved: (deck: ResultDeck) => boolean;
  /** 저장 개수가 가득 참 */
  saveFull: boolean;
}) {
  const { result } = saved;
  const [best, ...others] = result.decks;
  if (!best) return <p className="hint">조건에 맞는 덱을 찾지 못했습니다.</p>;
  const fmt = (n: number) => Math.round(n).toLocaleString();
  const isTeamLive = result.liveType === "multi" || result.liveType === "cheerful";
  const teamUsed = result.teammatesUsed ?? 0;
  const excluded = result.excludedByRelease ?? 0;
  const assumed = saved.assumed ?? [];
  const saveButton = (deck: ResultDeck, rank: number) => {
    const done = isSaved(deck);
    return (
      <button
        type="button"
        className="save-deck"
        aria-pressed={done}
        disabled={done || saveFull}
        title={saveFull ? "저장 공간이 가득 찼어요. 아래 덱 저장·비교에서 안 쓰는 덱을 지워 주세요." : undefined}
        onClick={() => onSave(deck, rank)}
      >
        {done ? "저장됨 ✓" : "이 덱 저장"}
      </button>
    );
  };

  return (
    <section className="result" aria-labelledby="best-deck">
      <div className="result-head">
        <div className="result-title">
          <h2 id="best-deck">최적 덱</h2>
          {saveButton(best, 1)}
        </div>
        <p className="sub">
          {songTitle.get(result.musicId) ?? `곡 ${result.musicId}`} {result.difficulty.toUpperCase()},{" "}
          {RESULT_LIVE_LABEL[result.liveType]} 1회 기준, &quot;{saved.presetName}&quot; 프리셋
          {result.worldBloomCharacterId !== undefined && `, ${charName.get(result.worldBloomCharacterId)} 챕터`}
          {isTeamLive && teamUsed > 0 && `, 팀원 ${teamUsed}명 입력값 반영`}
          {result.minEffectiveSkill !== undefined && `, 실효 스킬 ${fmtSkill(result.minEffectiveSkill)}% 이상`}
          {result.metaSource === "estimated" && <span className="est-badge">추정</span>}
          {result.metaSource === "average" && <span className="est-badge">평균</span>}
        </p>
        {assumed.length > 0 && (
          <p className="hint">출시 전 카드 {assumed.length}장을 뽑았다고 치고 계산했어요.</p>
        )}
        {excluded > 0 && (
          <p className="hint">이 이벤트 뒤에 나온 카드 {excluded}장은 뺐어요.</p>
        )}
        {result.decks.some((d) => d.cards.some((c) => c.preSkill)) && (
          <p className="hint">
            <span className="pre-skill inline">각전</span> 표시 카드는 각성 전 스킬이 더 높아서 그 스킬로 계산했어요. 게임에서도
            그 카드의 스킬을 각성 전으로 맞춰 주세요.
          </p>
        )}
        {result.minEffectiveSkill !== undefined && (
          <p className="hint">실효 스킬 {fmtSkill(result.minEffectiveSkill)}% 이상인 덱만 골랐어요.</p>
        )}
        {saved.fixed.length + saved.chars.length > 0 && (
          <p className="hint">
            {[
              saved.fixed.length > 0 && `고정 카드 ${saved.fixed.length}장`,
              saved.chars.length > 0 &&
                `고정 캐릭터 ${saved.chars.map((ch) => charName.get(ch)).join(", ")}(가장 좋은 카드로 선택)`,
            ]
              .filter(Boolean)
              .join("과 ")}
            을 넣은 덱이에요
            {saved.leaderChar !== null
              ? `, 리더는 ${charName.get(saved.leaderChar)}로 고정했어요`
              : saved.leader !== null && ", 리더도 고정했어요"}
            . 📌 표시가 고정한 카드예요.
          </p>
        )}
      </div>

      <dl className="stats">
        <div className="stat-main">
          <dt>
            <Term k="eventPoint" label="예상 이벤트 포인트" />
          </dt>
          <dd>{fmt(best.eventPoint)}</dd>
        </div>
        <div>
          <dt>
            <Term k="eventBonus" />
          </dt>
          <dd>+{best.eventBonus.toFixed(1).replace(/\.0$/, "")}%</dd>
        </div>
        <div>
          <dt>
            <Term k="power" />
          </dt>
          <dd>{fmt(best.power)}</dd>
        </div>
        <div>
          <dt>
            <Term k="effectiveSkill" />
          </dt>
          <dd>{fmtSkill(effectiveSkill(best))}%</dd>
        </div>
        <div>
          <dt>
            <Term k="liveScore" />
          </dt>
          <dd>{fmt(best.liveScore)}</dd>
        </div>
      </dl>

      <ol className="deck-cards">
        {best.cards.map((dc, i) => {
          const c = cardById.get(dc.cardId);
          return (
            <li key={dc.cardId} className={`deck-card attr-border-${c?.attr ?? "cute"}`}>
              {i === 0 && <span className="leader">리더</span>}
              {dc.preSkill && (
                <span className={`pre-skill${i === 0 ? " below-leader" : ""}`} title="각성 전 스킬로 계산했어요">
                  각전
                </span>
              )}
              {(saved.fixed.includes(dc.cardId) || (c !== undefined && saved.chars.includes(c.characterId))) && (
                <span className="pin" aria-label="고정한 카드">
                  📌
                </span>
              )}
              {c && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.thumbTrained ?? c.thumbNormal} alt="" width={128} height={128} />
              )}
              <span className="deck-card-name">{c ? charName.get(c.characterId) : dc.cardId}</span>
              <span className="deck-card-title">{c?.title}</span>
              <span className="deck-card-meta">
                {c && RARITY_LABEL[c.rarity]} 마랭 {dc.masterRank}
                {assumed.includes(dc.cardId) && " · 출시 전"}
              </span>
              <span className="deck-card-meta">
                보너스 +{dc.eventBonus}% 스킬 {fmtSkill(dc.skillScoreUp)}%{dc.preSkill && " (각전)"}
              </span>
              <button
                type="button"
                className="pin-toggle"
                aria-pressed={fixedNow.includes(dc.cardId)}
                onClick={() => onToggleFixed(dc.cardId)}
              >
                {fixedNow.includes(dc.cardId) ? "고정 해제" : "이 카드 고정"}
              </button>
            </li>
          );
        })}
      </ol>

      <PowerBreakdown deck={best} cardById={cardById} charName={charName} />

      {others.length > 0 && (
        <details className="others" open>
          <summary>다른 후보 {others.length}개</summary>
          <ol className="alt-list">
            {others.map((d, i) => (
              <li key={i} className="alt">
                <div className="alt-head">
                  <span className="alt-rank">{i + 2}위</span>
                  <span className="alt-ep">
                    {fmt(d.eventPoint)}pt <small>({fmt(d.eventPoint - best.eventPoint)})</small>
                  </span>
                  <span className="alt-meta">
                    보너스 +{d.eventBonus.toFixed(1).replace(/\.0$/, "")}%, 종합력 {fmt(d.power)}, 실효 스킬{" "}
                    {fmtSkill(effectiveSkill(d))}%
                  </span>
                  {saveButton(d, i + 2)}
                </div>
                <ol className="alt-cards">
                  {d.cards.map((dc, j) => {
                    const c = cardById.get(dc.cardId);
                    const name = c ? charName.get(c.characterId) : String(dc.cardId);
                    return (
                      <li
                        key={dc.cardId}
                        className={`alt-card attr-border-${c?.attr ?? "cute"}`}
                        title={`${name} ${c?.title ?? ""}`}
                      >
                        {j === 0 && <span className="leader">리더</span>}
                        {dc.preSkill && (
                          <span className={`pre-skill${j === 0 ? " below-leader" : ""}`} title="각성 전 스킬로 계산했어요">
                            각전
                          </span>
                        )}
                        {c && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={c.thumbTrained ?? c.thumbNormal} alt="" width={80} height={80} loading="lazy" />
                        )}
                        <span className="alt-card-name">{name}</span>
                        <span className="alt-card-meta">
                          {c && RARITY_LABEL[c.rarity]} 마랭 {dc.masterRank}
                          {assumed.includes(dc.cardId) && " · 출시 전"}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </li>
            ))}
          </ol>
        </details>
      )}

      <details className="assume">
        <summary>계산 기준 보기</summary>
        라이브 보너스(에너지) 미사용, 카드 레벨 최대 기준입니다. 카드는 이 이벤트가 끝나기 전에 출시된 보유 카드만 쓰고, 육성
        상태와 내실은 지금 입력한 값으로 계산해요. 실효 스킬은 리더 스킬 효과에 나머지 4명 스킬 효과 합의 0.2배를 더한 값이에요.
        {isTeamLive
          ? ` 1~5번째 스킬은 5명의 실효 스킬이 무작위 순서로 발동해서 평균으로, 앵콜(6번째 스킬)은 5명 중 종합력이 가장 높은 사람의 실효 스킬로 계산해요.${
              teamUsed > 0
                ? ` 팀원 ${teamUsed}명은 입력한 종합력·실효 스킬로${teamUsed < 4 ? ", 나머지 팀원은 내 덱과 같다고" : ""} 계산했어요.`
                : " 팀원은 입력하지 않아서 다른 4명이 나와 같은 덱이라고 가정했어요."
            }`
          : " 1~5번째 스킬은 덱 5장의 스킬이 무작위 순서로 발동해서 평균으로, 앵콜(6번째 스킬)은 리더 카드 스킬로 계산해요."}
        {result.metaSource === "estimated" &&
          ` 이 곡은 곡 데이터가 없어 길이가 비슷한 곡들로 점수를 추정했어요(곡 길이 ${formatTime(result.musicTime)}${
            result.musicTimeSource === "estimated" ? ", 노트 수로 추정" : result.musicTimeSource === "input" ? ", 입력값" : ""
          }). 덱 순위는 믿을 만하지만 포인트는 ${result.musicTimeSource === "estimated" ? "10%" : "6%"} 안팎 차이가 날 수 있어요.`}
        {result.metaSource === "average" &&
          ` 랜덤 곡은 이 서버 곡 ${result.averagedSongs}곡의 ${result.difficulty.toUpperCase()} 평균 기준이라, 실제로 걸린 곡에 따라 포인트가 위아래로 달라져요.`}
        {result.metaSource === "fallback" && " 선택한 곡의 점수 데이터를 불러오지 못해 혼자 놀이 엔비 EXPERT 기준으로 계산했습니다."}
      </details>
    </section>
  );
}

const POWER_COLUMNS = [
  { key: "base", label: "카드 기본" },
  { key: "areaItemBonus", label: "에어리어 아이템" },
  { key: "characterBonus", label: "캐릭터 랭크" },
  { key: "fixtureBonus", label: "마이세카이 인형" },
  { key: "gateBonus", label: "마이세카이 게이트" },
] as const;

/** 최적 덱의 종합력이 어떤 값들로 이뤄졌는지 펼쳐 보는 표 */
function PowerBreakdown({
  deck,
  cardById,
  charName,
}: {
  deck: RecommendResult["decks"][number];
  cardById: Map<number, CardView>;
  charName: Map<number, string>;
}) {
  const [open, setOpen] = useState(false);
  const fmt = (n: number) => Math.round(n).toLocaleString();
  const d = deck.powerDetail;
  const pct = (n: number) => (d.total > 0 ? `${((n / d.total) * 100).toFixed(1)}%` : "");

  return (
    <div className="power">
      <button type="button" className="power-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "종합력 계산 접기" : "종합력 계산 보기"}
      </button>
      {open && (
        <>
          <div className="power-scroll">
            <table className="power-table">
              <caption>종합력 {fmt(d.total)}의 구성</caption>
              <thead>
                <tr>
                  <th scope="col">카드</th>
                  {POWER_COLUMNS.map((c) => (
                    <th key={c.key} scope="col">
                      {c.label}
                    </th>
                  ))}
                  <th scope="col">칭호</th>
                  <th scope="col">합계</th>
                </tr>
              </thead>
              <tbody>
                {deck.cards.map((dc, i) => {
                  const c = cardById.get(dc.cardId);
                  return (
                    <tr key={dc.cardId}>
                      <th scope="row">
                        {i === 0 && <span className="power-leader">리더</span>}
                        {c ? charName.get(c.characterId) : dc.cardId}
                        {c && <small>{c.title}</small>}
                      </th>
                      {POWER_COLUMNS.map((col) => (
                        <td key={col.key}>{dc.powerDetail[col.key] ? fmt(dc.powerDetail[col.key]) : "-"}</td>
                      ))}
                      <td>-</td>
                      <td className="power-sum">{fmt(dc.powerDetail.total)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">덱 합계</th>
                  {POWER_COLUMNS.map((col) => (
                    <td key={col.key}>
                      {fmt(d[col.key])}
                      <small>{pct(d[col.key])}</small>
                    </td>
                  ))}
                  <td>
                    {fmt(d.honorBonus)}
                    <small>{pct(d.honorBonus)}</small>
                  </td>
                  <td className="power-sum">{fmt(d.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="hint power-note">
            카드 기본은 카드 레벨(최대 기준), 특훈, 마스터 랭크, 사이드 스토리, 마이세카이 캔버스를 반영한 카드 자체의
            종합력이에요. 에어리어 아이템·캐릭터 랭크·마이세카이 보너스는 카드 기본에 비율로 더해지고, 칭호 보너스는 덱
            전체에 한 번 더해져요. 값은 내실 화면과 보유 카드 체크 화면에 입력한 내용으로 계산했어요.
          </p>
        </>
      )}
    </div>
  );
}
