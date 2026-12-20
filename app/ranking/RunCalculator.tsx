"use client";

// 랭킹판 안의 이벤런 계산기: 지금 내 이벤트 포인트에서 원하는 등수의 점수(또는 직접 넣은 목표)까지
// 내 덱(저장한 덱 또는 직접 만든 덱)으로 한 곡만 계속 돈다고 치고
// 라이브 보너스별로 몇 판·라이브 보너스 몇 개·몇 시간이 필요한지 추정한다.
// - 곡: 공방(랜덤 곡), 혼자 놀이 엔비, 로스트 앤 파운드, 벚꽃비 중 하나 (모두 멀티 라이브)
// - 팀원 4명 실효 스킬: 공방 평균 200, 엔비 270(직접 입력 가능), 로스트 앤 파운드·벚꽃비 직접 입력(비우면 230)
// - 팀원 종합력은 내 덱과 같다고 봄
import { useEffect, useMemo, useState } from "react";
import { computeDecks } from "../deck/compute";
import CardPicker from "../deck/CardPicker";
import { useSavedDecks } from "../deck/useSavedDecks";
import { usePresets } from "../usePresets";
import type { CardView, MasterSnapshot } from "@/lib/master";
import { emptyGrowth } from "@/lib/presets";
import { RANDOM_MUSIC_ID, type ResultDeck } from "@/lib/recommendCore";
import type { Region } from "@/lib/region";
import type { SongOption } from "@/lib/songs";
import type { RankRow } from "@/lib/ranking";
import "./runCalc.css";

/** 라이브 보너스(소모 개수) → 이벤트 포인트 배율 */
const BOOST = [1, 5, 10, 15, 19, 23, 26, 29, 31, 33, 35];
/** 한 판에 곡 길이 말고 더 걸리는 시간(초): 방 입장·로딩·결과 화면 */
const OVERHEAD_SEC = 40;
const DIFFICULTIES = ["easy", "normal", "hard", "expert", "master", "append"];

type SongKey = "random" | "envy" | "lost" | "sakura";
const SONGS: { key: SongKey; musicId: number; label: string; defaultSkill: number; editable: boolean }[] = [
  { key: "random", musicId: RANDOM_MUSIC_ID, label: "공방 (랜덤 곡)", defaultSkill: 200, editable: false },
  { key: "envy", musicId: 74, label: "혼자 놀이 엔비", defaultSkill: 270, editable: true },
  { key: "lost", musicId: 226, label: "로스트 앤 파운드", defaultSkill: 230, editable: true },
  { key: "sakura", musicId: 10004, label: "벚꽃비", defaultSkill: 230, editable: true },
];

interface Saved {
  current: string;
  target: string;
  /** 목표로 고른 등수 (null이면 직접 넣은 목표 포인트) */
  targetRank: number | null;
  song: SongKey;
  skill: Partial<Record<SongKey, string>>;
  bonus: number;
  difficulty: string;
  deckId: string;
  draft: number[];
}
const storageKey = (region: Region) => `sekai-deck-kr:run-calc:${region}`;

const fmt = (n: number) => Math.round(n).toLocaleString("ko-KR");
const num = (s: string) => Number(s.replace(/[^0-9]/g, "")) || 0;
const timeText = (sec: number) => {
  const m = Math.round(sec / 60);
  return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`;
};

interface Result {
  deck: ResultDeck;
  /** 라이브 보너스 없이 한 판 포인트 */
  basePoint: number;
  musicTime: number;
  teammateSkill: number;
  songLabel: string;
  averagedSongs?: number;
  effectiveSkill: number;
  eventId: number;
}

export default function RunCalculator({
  region,
  snapshot,
  songs,
  eventId,
  rows,
  pickRank,
}: {
  region: Region;
  snapshot: MasterSnapshot;
  songs: SongOption[];
  /** 랭킹판의 이벤트 */
  eventId: number | null;
  /** 지금 순위 (목표 등수 고르기용) */
  rows: RankRow[];
  /** 랭킹판에서 "이 등수를 목표로"를 누르면 그 등수 (누를 때마다 새 객체) */
  pickRank: { r: number } | null;
}) {
  const { ready, active } = usePresets();
  const savedDecks = useSavedDecks(region);
  const owned = active?.cards ?? {};

  const event = eventId ? { id: eventId } : null;

  const available = useMemo(() => new Set(songs.map((s) => s.id)), [songs]);
  const songChoices = SONGS.filter((s) => s.musicId === RANDOM_MUSIC_ID || available.has(s.musicId));

  const [form, setForm] = useState<Saved>({
    current: "",
    target: "",
    targetRank: null,
    song: "envy",
    skill: {},
    bonus: 3,
    difficulty: "expert",
    deckId: "",
    draft: [],
  });
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey(region));
      if (raw) setForm((f) => ({ ...f, ...(JSON.parse(raw) as Partial<Saved>) }));
    } catch {
      // 무시
    }
    setLoaded(true);
  }, [region]);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey(region), JSON.stringify(form));
    } catch {
      // 무시
    }
  }, [loaded, form, region]);
  const set = <K extends keyof Saved>(k: K, v: Saved[K]) => setForm((f) => ({ ...f, [k]: v }));

  const song = songChoices.find((s) => s.key === form.song) ?? songChoices[0];
  const teammateSkill = song.editable ? num(form.skill[song.key] ?? "") || song.defaultSkill : song.defaultSkill;

  // 덱: 저장한 덱 또는 직접 만들기("manual")
  const deckMode = form.deckId === "manual" ? "manual" : "saved";
  const savedDeck = savedDecks.decks.find((d) => d.id === form.deckId) ?? (deckMode === "saved" ? savedDecks.decks[0] : undefined);
  const cardById = useMemo(() => new Map(snapshot.cards.map((c) => [c.id, c])), [snapshot.cards]);
  const charName = useMemo(() => new Map(snapshot.characters.map((c) => [c.id, c.name])), [snapshot.characters]);
  const pickable = useMemo<CardView[]>(() => snapshot.cards.filter((c) => owned[c.id]), [snapshot.cards, owned]);
  const deckIds = deckMode === "manual" ? form.draft : savedDeck?.cardIds ?? [];

  const toggleDraft = (id: number) => {
    const card = cardById.get(id);
    if (!card) return;
    setForm((f) => {
      const list = f.draft;
      if (list.includes(id)) return { ...f, draft: list.filter((x) => x !== id) };
      const same = list.findIndex((x) => cardById.get(x)?.characterId === card.characterId);
      if (same >= 0) return { ...f, draft: list.map((x, i) => (i === same ? id : x)) };
      return list.length >= 5 ? f : { ...f, draft: [...list, id] };
    });
  };
  const makeLeader = (id: number) => setForm((f) => ({ ...f, draft: [id, ...f.draft.filter((x) => x !== id)] }));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const run = async () => {
    if (!event || !active) return;
    if (deckIds.length !== 5) {
      setError("덱 카드 5장을 정해 주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const base = {
        eventId: event.id,
        liveType: "multi" as const,
        musicId: song.musicId,
        difficulty: form.difficulty,
        cards: { ...(savedDeck?.extraCards ?? {}), ...owned },
        characterRanks: active.characterRanks ?? {},
        growth: { ...emptyGrowth(), ...active.growth },
        evaluateDecks: [deckIds],
        region,
      };
      // 1) 내 덱 종합력 구하기 → 2) 팀원 4명을 내 덱 종합력 + 입력한 실효 스킬로 두고 다시 계산
      const first = await computeDecks({ ...base, teammates: [] });
      const ev1 = first.evaluations?.[0];
      if (!ev1 || !ev1.ok) throw new Error(ev1 && !ev1.ok ? ev1.error : "덱을 계산하지 못했어요.");
      const mate = { power: ev1.deck.power, skill: teammateSkill };
      const second = await computeDecks({ ...base, teammates: [mate, mate, mate, mate] });
      const ev = second.evaluations?.[0];
      if (!ev || !ev.ok) throw new Error(ev && !ev.ok ? ev.error : "덱을 계산하지 못했어요.");
      const cards = ev.deck.cards;
      setResult({
        deck: ev.deck,
        basePoint: ev.deck.eventPoint,
        musicTime: second.musicTime,
        teammateSkill,
        songLabel: song.label,
        averagedSongs: second.averagedSongs,
        effectiveSkill: cards.reduce((a, c, i) => a + (i === 0 ? c.skillScoreUp : c.skillScoreUp * 0.2), 0),
        eventId: event.id,
      });
    } catch (e) {
      const err = e as Error;
      setError(err.message === "Failed to fetch" ? "서버에 연결하지 못했어요." : err.message);
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  // 랭킹판에서 등수를 목표로 고르면 반영
  useEffect(() => {
    if (pickRank) setForm((f) => ({ ...f, targetRank: pickRank.r }));
  }, [pickRank]);

  // 곡·덱·조건이 바뀌면 이전 결과는 지움 (점수·목표·보너스는 결과 그대로 다시 계산)
  const condKey = [eventId, song.key, teammateSkill, form.difficulty, deckIds.join(",")].join("|");
  useEffect(() => setResult(null), [condKey]);

  const current = num(form.current);
  // 등수를 목표로 고르면 그 등수 점수 + 1 (그 사람을 넘어서기)
  const rankRow = form.targetRank !== null ? rows.find((r) => r.r === form.targetRank) : undefined;
  const target = rankRow ? rankRow.s + 1 : num(form.target);
  // 지금 점수면 몇 위쯤인지 (받은 순위 기준)
  const myRank = useMemo(() => {
    if (!current || rows.length === 0) return null;
    const sorted = [...rows].sort((a, b) => a.r - b.r);
    const above = sorted.filter((r) => r.s > current);
    if (above.length === 0) return { text: "1위" };
    const last = above[above.length - 1];
    const next = sorted.find((r) => r.s <= current);
    if (last.r < 100 && next && next.r === last.r + 1) return { text: `${next.r}위` };
    return next ? { text: `${last.r.toLocaleString("ko-KR")}위 ~ ${next.r.toLocaleString("ko-KR")}위 사이` } : { text: `${last.r.toLocaleString("ko-KR")}위 밖` };
  }, [current, rows]);
  const remaining = Math.max(0, target - current);
  const perGameSec = (result?.musicTime ?? 0) + OVERHEAD_SEC;
  const table = result
    ? BOOST.map((mult, bonus) => {
        const point = result.basePoint * mult;
        const plays = remaining > 0 ? Math.ceil(remaining / point) : 0;
        return { bonus, mult, point, plays, energy: plays * bonus, sec: plays * perGameSec };
      })
    : [];
  const chosen = table[form.bonus];

  if (!ready) return <div className="runcalc" />;

  return (
    <div className="runcalc">
      <p className="hint">
        지금 내 점수에서 원하는 등수(또는 목표 점수)까지, 내 덱으로 한 곡만 계속 돈다면 몇 판·라이브 보너스 몇 개·몇 시간이
        필요한지 어림해 줘요. (멀티 라이브 기준)
      </p>

      {!active || Object.keys(owned).length === 0 ? (
        <p className="notice">먼저 &apos;보유 카드 체크&apos;에서 카드를 넣어 주세요. 덱 계산에 보유 카드의 육성 상태를 써요.</p>
      ) : (
        <>
          <section className="run-card">
            <h3>1. 점수</h3>
            <div className="run-grid">
              <label className="run-field">
                <span>지금 내 이벤트 포인트</span>
                <input inputMode="numeric" placeholder="예: 1,250,000" value={form.current} onChange={(e) => set("current", e.target.value)} />
              </label>
              <label className="run-field">
                <span>목표 등수</span>
                <select
                  value={form.targetRank ?? ""}
                  onChange={(e) => set("targetRank", e.target.value === "" ? null : Number(e.target.value))}
                >
                  <option value="">직접 입력</option>
                  {rows.map((r) => (
                    <option key={r.r} value={r.r}>
                      {r.r.toLocaleString("ko-KR")}위 · {fmt(r.s)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="run-field">
                <span>목표 포인트</span>
                {rankRow ? (
                  <input value={`${fmt(rankRow.s + 1)} (${rankRow.r.toLocaleString("ko-KR")}위 + 1)`} disabled />
                ) : (
                  <input inputMode="numeric" placeholder="예: 5,000,000" value={form.target} onChange={(e) => set("target", e.target.value)} />
                )}
              </label>
            </div>
            {(myRank || target > 0) && (
              <p className="run-remain">
                {myRank && <>지금 점수면 약 {myRank.text}예요. </>}
                {target > 0 &&
                  (remaining > 0 ? (
                    <>
                      {rankRow ? `${rankRow.r.toLocaleString("ko-KR")}위 점수를 넘으려면 ` : "목표까지 "}
                      <strong>{fmt(remaining)}</strong> 포인트 남았어요.
                    </>
                  ) : (
                    "이미 목표에 도달했어요."
                  ))}
              </p>
            )}
            {rankRow && <p className="hint">등수 점수는 지금 기록 기준이라, 그 사람도 계속 달리면 목표가 더 올라가요.</p>}
          </section>

          <section className="run-card">
            <h3>2. 돌 곡</h3>
            <div className="run-songs" role="radiogroup" aria-label="곡">
              {songChoices.map((s) => (
                <button key={s.key} type="button" role="radio" aria-checked={s.key === song.key} onClick={() => set("song", s.key)}>
                  {s.label}
                </button>
              ))}
            </div>
            <div className="run-grid">
              <label className="run-field">
                <span>팀원 4명 평균 실효 스킬(%)</span>
                {song.editable ? (
                  <input
                    inputMode="numeric"
                    placeholder={String(song.defaultSkill)}
                    value={form.skill[song.key] ?? ""}
                    onChange={(e) => set("skill", { ...form.skill, [song.key]: e.target.value })}
                  />
                ) : (
                  <input value="200 (공방 평균)" disabled />
                )}
              </label>
              <label className="run-field">
                <span>난이도</span>
                <select value={form.difficulty} onChange={(e) => set("difficulty", e.target.value)}>
                  {DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>
                      {d.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>
              <label className="run-field">
                <span>주로 쓸 라이브 보너스</span>
                <select value={form.bonus} onChange={(e) => set("bonus", Number(e.target.value))}>
                  {BOOST.map((m, b) => (
                    <option key={b} value={b}>
                      {b}개 (×{m})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="hint">
              {song.key === "random"
                ? "공방은 랜덤 곡이라 이 서버 곡 전체 평균으로 계산하고, 팀원 실효 스킬은 평균 200%로 봐요."
                : `팀원 실효 스킬을 비우면 ${song.defaultSkill}%로 계산해요.`}{" "}
              팀원 종합력은 내 덱과 같다고 봐요.
            </p>
          </section>

          <section className="run-card">
            <h3>3. 내 덱</h3>
            <div className="run-songs" role="radiogroup" aria-label="덱 고르는 방법">
              <button type="button" role="radio" aria-checked={deckMode === "saved"} onClick={() => set("deckId", savedDecks.decks[0]?.id ?? "")}>
                저장한 덱 불러오기
              </button>
              <button type="button" role="radio" aria-checked={deckMode === "manual"} onClick={() => set("deckId", "manual")}>
                직접 만들기
              </button>
            </div>

            {deckMode === "saved" &&
              (savedDecks.decks.length === 0 ? (
                <p className="hint">아직 저장한 덱이 없어요. 덱 편성 도우미에서 덱을 저장하거나, &apos;직접 만들기&apos;로 골라 주세요.</p>
              ) : (
                <label className="run-field run-wide">
                  <span>저장한 덱</span>
                  <select value={savedDeck?.id ?? ""} onChange={(e) => set("deckId", e.target.value)}>
                    {savedDecks.decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}

            {deckIds.length > 0 && (
              <ol className="run-deck">
                {Array.from({ length: 5 }, (_, i) => {
                  const id = deckIds[i];
                  const c = id !== undefined ? cardById.get(id) : undefined;
                  if (!c) return <li key={`e${i}`} className="run-slot empty">{i === 0 ? "리더" : `${i + 1}번`}</li>;
                  return (
                    <li key={id} className={`run-slot attr-border-${c.attr}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={c.thumbTrained ?? c.thumbNormal} alt="" width={56} height={56} />
                      <span className="run-slot-name">{charName.get(c.characterId)}</span>
                      {deckMode === "manual" && (
                        <span className="run-slot-btns">
                          {i === 0 ? (
                            <em>리더</em>
                          ) : (
                            <button type="button" onClick={() => makeLeader(id)}>
                              리더
                            </button>
                          )}
                          <button type="button" aria-label="빼기" onClick={() => toggleDraft(id)}>
                            ✕
                          </button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}

            {deckMode === "manual" && (
              <>
                <p className="hint">보유 카드에서 5장을 고르세요. 첫 번째 카드가 리더예요.</p>
                <CardPicker
                  cards={pickable}
                  characters={snapshot.characters}
                  selected={form.draft}
                  full={form.draft.length >= 5}
                  onToggle={toggleDraft}
                  mode="build"
                />
              </>
            )}
          </section>

          <div className="run-actions">
            <button type="button" className="run-go" disabled={busy || deckIds.length !== 5 || !event} onClick={run}>
              {busy ? "계산 중…" : "계산하기"}
            </button>
            {error && <p className="run-error">{error}</p>}
          </div>

          {result && (
            <section className="run-card run-result" aria-live="polite">
              <h3>결과</h3>
              <p className="hint">
                {result.songLabel} {form.difficulty.toUpperCase()} · 멀티 라이브 · 팀원 실효 스킬 {result.teammateSkill}%
                {result.averagedSongs ? ` · 곡 ${result.averagedSongs}개 평균` : ""} · 한 판 약 {Math.round(perGameSec)}초(곡 길이 + 대기 {OVERHEAD_SEC}초)로 계산
              </p>
              <div className="run-stats">
                <div>
                  <span>내 덱</span>
                  <strong>종합력 {fmt(result.deck.power)}</strong>
                  <small>
                    실효 스킬 {result.effectiveSkill.toFixed(1)}% · 이벤트 보너스 {result.deck.eventBonus.toFixed(1)}%
                  </small>
                </div>
                <div>
                  <span>한 판 포인트 (보너스 없이)</span>
                  <strong>{fmt(result.basePoint)}</strong>
                  <small>보너스 {form.bonus}개면 {fmt(result.basePoint * BOOST[form.bonus])}</small>
                </div>
                {chosen && remaining > 0 && (
                  <div className="run-highlight">
                    <span>라이브 보너스 {form.bonus}개로 돌면</span>
                    <strong>{fmt(chosen.plays)}판</strong>
                    <small>
                      라이브 보너스 {fmt(chosen.energy)}개 · 약 {timeText(chosen.sec)}
                    </small>
                  </div>
                )}
              </div>

              {remaining > 0 ? (
                <table className="run-table">
                  <thead>
                    <tr>
                      <th>라이브 보너스</th>
                      <th>한 판 포인트</th>
                      <th>필요 판수</th>
                      <th>쓰는 보너스</th>
                      <th>예상 시간</th>
                    </tr>
                  </thead>
                  <tbody>
                    {table.map((r) => (
                      <tr key={r.bonus} className={r.bonus === form.bonus ? "on" : ""} onClick={() => set("bonus", r.bonus)}>
                        <td>
                          {r.bonus}개 <small>×{r.mult}</small>
                        </td>
                        <td>{fmt(r.point)}</td>
                        <td>
                          <strong>{fmt(r.plays)}판</strong>
                        </td>
                        <td>{fmt(r.energy)}개</td>
                        <td>{timeText(r.sec)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="hint">목표 포인트를 지금 점수보다 크게 넣으면 필요한 판수를 보여 줘요.</p>
              )}
              <p className="run-note">
                실제 점수는 판마다 판정·팀원·곡(공방)에 따라 달라져서 어림값이에요. 라이브 보너스는 자연 회복분과 아이템을 합친 개수예요.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
