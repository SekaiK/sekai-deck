"use client";
// 덱 저장·비교: 저장한 덱(최적 덱 찾기 결과 또는 직접 만든 덱)을 지금 고른 조건(이벤트·곡·라이브·팀원·내실)으로
// 다시 계산해서 나란히 비교한다. 덱마다 어느 항목에서 앞서는지 표시한다.
import { useMemo, useState } from "react";
import type { CardView, Rarity } from "@/lib/master";
import type { OwnedCard } from "@/lib/presets";
import type { DeckEvaluation, ResultDeck } from "@/lib/recommendCore";
import CardPicker from "./CardPicker";
import { effectiveSkill, fmtInt, fmtSkill } from "./deckUtil";
import { MAX_SAVED_DECKS, type DeckStats, type SavedDeck } from "./useSavedDecks";
import "./compare.css";

/** 한 번에 비교할 수 있는 덱 수 */
const MAX_COMPARE = 6;

const RARITY_LABEL: Record<Rarity, string> = {
  rarity_4: "★4",
  rarity_birthday: "생일",
  rarity_3: "★3",
  rarity_2: "★2",
  rarity_1: "★1",
};

type Metric = {
  key: string;
  label: string;
  value: (d: ResultDeck) => number;
  show: (n: number) => string;
  /** 차이 표시 */
  diff: (n: number) => string;
  help?: string;
};

const METRICS: Metric[] = [
  {
    key: "eventPoint",
    label: "예상 이벤트 포인트",
    value: (d) => d.eventPoint,
    show: (n) => `${fmtInt(n)}pt`,
    diff: (n) => `${fmtInt(n)}pt`,
    help: "라이브 1회에 받는 이벤트 포인트. 이벤트를 달릴 때 가장 중요한 값이에요.",
  },
  {
    key: "liveScore",
    label: "예상 점수",
    value: (d) => d.liveScore,
    show: fmtInt,
    diff: fmtInt,
  },
  {
    key: "eventBonus",
    label: "이벤트 보너스",
    value: (d) => d.eventBonus,
    show: (n) => `+${fmtSkill(n)}%`,
    diff: (n) => `${fmtSkill(n)}%p`,
  },
  {
    key: "power",
    label: "종합력",
    value: (d) => d.power,
    show: fmtInt,
    diff: fmtInt,
  },
  {
    key: "effectiveSkill",
    label: "실효 스킬",
    value: (d) => effectiveSkill(d),
    show: (n) => `${fmtSkill(n)}%`,
    diff: (n) => `${fmtSkill(n)}%p`,
    help: "리더 스킬 효과 + 나머지 4명 스킬 효과 합 × 0.2",
  },
  {
    key: "leaderSkill",
    label: "리더 스킬",
    value: (d) => d.cards[0]?.skillScoreUp ?? 0,
    show: (n) => `${fmtSkill(n)}%`,
    diff: (n) => `${fmtSkill(n)}%p`,
  },
];

/** 비교 결과의 덱 하나 */
type Row = { deck: SavedDeck; ev: DeckEvaluation };

export function statsOf(d: ResultDeck): DeckStats {
  return {
    eventPoint: d.eventPoint,
    liveScore: d.liveScore,
    power: d.power,
    eventBonus: d.eventBonus,
    effectiveSkill: effectiveSkill(d),
  };
}

export default function DeckCompare({
  saved,
  onAdd,
  onRemove,
  onRename,
  cardById,
  charName,
  characters,
  pickable,
  extraFor,
  conditionLabel,
  conditionKey,
  evaluate,
}: {
  saved: SavedDeck[];
  onAdd: (deck: Omit<SavedDeck, "id" | "createdAt">) => SavedDeck | null;
  onRemove: (id: string) => void;
  onRename: (id: string, name: string) => void;
  cardById: Map<number, CardView>;
  charName: Map<number, string>;
  characters: { id: number; name: string }[];
  /** 직접 만들 때 고를 수 있는 카드 (이 이벤트에서 쓸 수 있는 보유 카드 + 가졌다고 친 출시 전 카드) */
  pickable: CardView[];
  /** 덱에 든 출시 전 카드(가졌다고 친 카드)의 육성 상태 */
  extraFor: (cardIds: number[]) => Record<number, OwnedCard> | undefined;
  /** 지금 조건 설명 */
  conditionLabel: string;
  /** 조건이 바뀌었는지 알아보는 값 */
  conditionKey: string;
  /** 덱들을 지금 조건으로 계산 */
  evaluate: (decks: SavedDeck[]) => Promise<DeckEvaluation[]>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ key: string; label: string; rows: Row[] } | null>(null);
  // 직접 만들기
  const [building, setBuilding] = useState(false);
  const [draft, setDraft] = useState<number[]>([]);
  const [draftName, setDraftName] = useState("");
  const [buildMsg, setBuildMsg] = useState<string | null>(null);
  // 이름 바꾸기
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const savedIds = new Set(saved.map((d) => d.id));
  const selectedNow = selected.filter((id) => savedIds.has(id));
  const pickableIds = useMemo(() => new Set(pickable.map((c) => c.id)), [pickable]);

  const toggleSelect = (id: string) =>
    setSelected((list) => {
      const cur = list.filter((x) => savedIds.has(x));
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      return cur.length >= MAX_COMPARE ? cur : [...cur, id];
    });

  const runCompare = async (ids: string[] = selectedNow) => {
    const list = ids.map((id) => saved.find((d) => d.id === id)).filter((d): d is SavedDeck => Boolean(d));
    if (list.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const evs = await evaluate(list);
      setResult({ key: conditionKey, label: conditionLabel, rows: list.map((deck, i) => ({ deck, ev: evs[i] })) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // ---- 직접 만들기 ----
  /** 카드 넣기/빼기. 같은 캐릭터 카드가 있으면 그 자리를 바꿈 */
  const toggleDraft = (id: number) => {
    setBuildMsg(null);
    const card = cardById.get(id);
    if (!card) return;
    setDraft((list) => {
      if (list.includes(id)) return list.filter((x) => x !== id);
      const same = list.findIndex((x) => cardById.get(x)?.characterId === card.characterId);
      if (same >= 0) return list.map((x, i) => (i === same ? id : x));
      return list.length >= 5 ? list : [...list, id];
    });
  };
  const makeLeader = (id: number) => setDraft((list) => [id, ...list.filter((x) => x !== id)]);
  const startEdit = (deck: SavedDeck) => {
    setDraft(deck.cardIds.filter((id) => pickableIds.has(id)));
    setDraftName(`${deck.name} (수정)`);
    setBuilding(true);
    setBuildMsg(
      deck.cardIds.every((id) => pickableIds.has(id))
        ? null
        : "지금 이벤트에서 쓸 수 없는 카드는 빼고 불러왔어요.",
    );
  };

  const saveDraft = async () => {
    if (draft.length !== 5) return;
    if (saved.length >= MAX_SAVED_DECKS) {
      setBuildMsg(`덱은 ${MAX_SAVED_DECKS}개까지 저장할 수 있어요. 안 쓰는 덱을 지워 주세요.`);
      return;
    }
    const name = draftName.trim() || `직접 만든 덱 ${saved.filter((d) => d.origin === "manual").length + 1}`;
    const temp: SavedDeck = {
      id: "draft",
      name,
      cardIds: draft,
      createdAt: Date.now(),
      origin: "manual",
      extraCards: extraFor(draft),
    };
    setBusy(true);
    setBuildMsg(null);
    try {
      const [ev] = await evaluate([temp]);
      if (!ev?.ok) {
        setBuildMsg(ev?.error ?? "이 덱을 계산하지 못했어요.");
        return;
      }
      const added = onAdd({
        name,
        cardIds: draft,
        origin: "manual",
        context: conditionLabel,
        stats: statsOf(ev.deck),
        extraCards: temp.extraCards,
      });
      if (!added) return;
      setDraft([]);
      setDraftName("");
      setBuildMsg(`"${name}"을(를) 저장했어요. 비교할 덱에도 넣어 두었어요.`);
      setSelected((list) => [...list.filter((x) => savedIds.has(x)), added.id].slice(-MAX_COMPARE));
    } catch (e) {
      setBuildMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const stale = result !== null && result.key !== conditionKey;

  return (
    <section className="compare" aria-labelledby="compare-title">
      <div className="compare-head">
        <h2 id="compare-title">덱 저장·비교</h2>
        <p className="hint">
          최적 덱 결과에서 &quot;이 덱 저장&quot;을 누르거나 아래에서 덱을 직접 만들어 저장한 뒤, 비교할 덱을 골라 비교하기를
          누르세요. 비교는 저장할 때 값이 아니라 <strong>지금 고른 이벤트·곡·라이브 조건</strong>으로 다시 계산해요. 저장한 덱은 이
          브라우저에 보관돼요.
        </p>
      </div>

      {saved.length === 0 ? (
        <p className="hint compare-empty">아직 저장한 덱이 없어요.</p>
      ) : (
        <ul className="saved-list">
          {saved.map((d) => {
            const on = selectedNow.includes(d.id);
            const usableHere = d.cardIds.every((id) => pickableIds.has(id));
            return (
              <li key={d.id} className={`saved-deck${on ? " on" : ""}`}>
                <label className="saved-check">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!on && selectedNow.length >= MAX_COMPARE}
                    onChange={() => toggleSelect(d.id)}
                    aria-label={`${d.name} 비교에 넣기`}
                  />
                </label>
                <div className="saved-body">
                  <div className="saved-title">
                    {editing?.id === d.id ? (
                      <form
                        className="saved-rename"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (editing.name.trim()) onRename(d.id, editing.name.trim());
                          setEditing(null);
                        }}
                      >
                        <input
                          value={editing.name}
                          maxLength={40}
                          autoFocus
                          onChange={(e) => setEditing({ id: d.id, name: e.target.value })}
                          aria-label="덱 이름"
                        />
                        <button type="submit">확인</button>
                      </form>
                    ) : (
                      <strong>{d.name}</strong>
                    )}
                    <span className="saved-origin">{d.origin === "manual" ? "직접 만듦" : "추천 결과"}</span>
                    {!usableHere && <span className="saved-warn">이 이벤트에서 못 쓰는 카드 있음</span>}
                  </div>
                  <MiniCards ids={d.cardIds} cardById={cardById} charName={charName} />
                  {(d.context || d.stats) && (
                    <p className="saved-context">
                      {d.context}
                      {d.stats && ` · 저장 당시 ${fmtInt(d.stats.eventPoint)}pt, 종합력 ${fmtInt(d.stats.power)}`}
                    </p>
                  )}
                </div>
                <div className="saved-actions">
                  <button type="button" onClick={() => setEditing({ id: d.id, name: d.name })}>
                    이름
                  </button>
                  <button type="button" onClick={() => startEdit(d)}>
                    고쳐 만들기
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      onRemove(d.id);
                      setSelected((list) => list.filter((x) => x !== d.id));
                    }}
                  >
                    삭제
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="compare-actions">
        <button
          type="button"
          className="run"
          disabled={busy || selectedNow.length === 0}
          onClick={() => runCompare()}
        >
          {busy ? "계산 중…" : `선택한 덱 비교 (${selectedNow.length}/${MAX_COMPARE})`}
        </button>
        <button type="button" onClick={() => setBuilding((b) => !b)} aria-expanded={building}>
          {building ? "직접 만들기 닫기" : "+ 덱 직접 만들기"}
        </button>
        {selectedNow.length === 1 && <span className="hint">덱 하나만 골라도 지금 조건의 값을 볼 수 있어요.</span>}
      </div>

      {building && (
        <div className="builder">
          <h3>덱 직접 만들기</h3>
          <p className="hint">
            카드 5장을 고르세요. 첫 번째 카드가 리더예요. 다른 카드의 &quot;리더&quot;를 누르면 리더를 바꿀 수 있어요. 지금 고른
            이벤트에서 쓸 수 있는 보유 카드만 고를 수 있어요.
          </p>
          <ol className="builder-slots">
            {Array.from({ length: 5 }, (_, i) => {
              const id = draft[i];
              const c = id !== undefined ? cardById.get(id) : undefined;
              if (id === undefined || !c) {
                return (
                  <li key={`empty-${i}`} className="builder-slot empty">
                    {i === 0 ? "리더" : `${i + 1}번`}
                  </li>
                );
              }
              return (
                <li key={id} className={`builder-slot attr-border-${c.attr}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.thumbTrained ?? c.thumbNormal} alt="" width={64} height={64} />
                  <span className="builder-name">{charName.get(c.characterId)}</span>
                  <span className="builder-title">
                    {RARITY_LABEL[c.rarity]} {c.title}
                  </span>
                  <span className="builder-btns">
                    {i === 0 ? (
                      <span className="builder-leader">리더</span>
                    ) : (
                      <button type="button" onClick={() => makeLeader(id)}>
                        리더
                      </button>
                    )}
                    <button type="button" aria-label="빼기" onClick={() => toggleDraft(id)}>
                      ✕
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="builder-save">
            <input
              value={draftName}
              maxLength={40}
              placeholder="덱 이름 (비우면 자동)"
              onChange={(e) => setDraftName(e.target.value)}
              aria-label="덱 이름"
            />
            <button type="button" className="run" disabled={busy || draft.length !== 5} onClick={saveDraft}>
              {draft.length === 5 ? "이 덱 저장" : `카드 ${5 - draft.length}장 더 고르기`}
            </button>
            {draft.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDraft([]);
                  setBuildMsg(null);
                }}
              >
                비우기
              </button>
            )}
          </div>
          {buildMsg && <p className="hint builder-msg">{buildMsg}</p>}
          <CardPicker cards={pickable} characters={characters} selected={draft} full={draft.length >= 5} onToggle={toggleDraft} mode="build" />
        </div>
      )}

      {error && (
        <section className="notice error">
          <p>{error}</p>
        </section>
      )}

      {result && (
        <CompareTable
          rows={result.rows}
          label={result.label}
          stale={stale}
          onRerun={() => runCompare(result.rows.map((r) => r.deck.id).filter((id) => savedIds.has(id)))}
          busy={busy}
          cardById={cardById}
          charName={charName}
        />
      )}
    </section>
  );
}

function MiniCards({
  ids,
  cardById,
  charName,
}: {
  ids: number[];
  cardById: Map<number, CardView>;
  charName: Map<number, string>;
}) {
  return (
    <ol className="mini-cards">
      {ids.map((id, i) => {
        const c = cardById.get(id);
        const name = c ? `${charName.get(c.characterId)} ${c.title}` : `카드 ${id}`;
        return (
          <li key={id} className={`mini-card attr-border-${c?.attr ?? "cute"}`} title={name}>
            {i === 0 && <span className="mini-leader">L</span>}
            {c ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.thumbTrained ?? c.thumbNormal} alt={name} width={40} height={40} loading="lazy" />
            ) : (
              <span className="mini-missing">?</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function CompareTable({
  rows,
  label,
  stale,
  onRerun,
  busy,
  cardById,
  charName,
}: {
  rows: Row[];
  label: string;
  stale: boolean;
  onRerun: () => void;
  busy: boolean;
  cardById: Map<number, CardView>;
  charName: Map<number, string>;
}) {
  const ok = rows.filter((r): r is { deck: SavedDeck; ev: { ok: true; deck: ResultDeck } } => r.ev.ok);
  // 항목마다 가장 높은 값
  const bestOf = new Map(METRICS.map((m) => [m.key, Math.max(...ok.map((r) => m.value(r.ev.deck)))]));
  const worstOf = new Map(METRICS.map((m) => [m.key, Math.min(...ok.map((r) => m.value(r.ev.deck)))]));
  // 모든 덱이 같은 값인 항목은 앞서는 덱이 없음
  const allSame = (m: Metric) => (bestOf.get(m.key) ?? 0) - (worstOf.get(m.key) ?? 0) < 1e-6;
  const isBest = (m: Metric, d: ResultDeck) =>
    ok.length > 1 && !allSame(m) && m.value(d) >= (bestOf.get(m.key) ?? 0) - 1e-9;

  // 요약: 이벤트 포인트 1·2위 차이와 덱마다 앞서는 항목
  const ranked = [...ok].sort((a, b) => b.ev.deck.eventPoint - a.ev.deck.eventPoint);
  const [first, second] = ranked;
  const gap = first && second ? first.ev.deck.eventPoint - second.ev.deck.eventPoint : 0;
  const strengths = (d: ResultDeck) => METRICS.filter((m) => isBest(m, d)).map((m) => m.label);

  return (
    <div className="compare-result">
      <div className="compare-result-head">
        <h3>비교 결과</h3>
        <p className="hint">{label} 기준</p>
        {stale && (
          <p className="hint compare-stale">
            비교한 뒤에 조건이 바뀌었어요.{" "}
            <button type="button" onClick={onRerun} disabled={busy}>
              지금 조건으로 다시 비교
            </button>
          </p>
        )}
      </div>

      {ok.length > 1 && first && second && (
        <p className="compare-summary">
          이벤트 포인트는 <strong>{first.deck.name}</strong>
          {gap < 0.5
            ? `과(와) ${second.deck.name}이(가) 같아요.`
            : `이(가) 가장 높아요. 2위 ${second.deck.name}보다 ${fmtInt(gap)}pt(${((gap / Math.max(1, second.ev.deck.eventPoint)) * 100).toFixed(1)}%) 많아요.`}
        </p>
      )}

      <div className="compare-scroll">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col" className="compare-corner">
                항목
              </th>
              {rows.map((r) => (
                <th key={r.deck.id} scope="col">
                  <span className="compare-deck-name">{r.deck.name}</span>
                  <MiniCards ids={r.deck.cardIds} cardById={cardById} charName={charName} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => (
              <tr key={m.key}>
                <th scope="row" title={m.help}>
                  {m.label}
                </th>
                {rows.map((r) => {
                  if (!r.ev.ok) {
                    return m === METRICS[0] ? (
                      <td key={r.deck.id} rowSpan={METRICS.length + (ok.length > 1 ? 1 : 0)} className="compare-error">
                        {r.ev.error}
                      </td>
                    ) : null;
                  }
                  const v = m.value(r.ev.deck);
                  const best = isBest(m, r.ev.deck);
                  const diff = (bestOf.get(m.key) ?? v) - v;
                  return (
                    <td key={r.deck.id} className={best ? "best" : undefined}>
                      <span className="compare-value">{m.show(v)}</span>
                      {ok.length > 1 &&
                        (allSame(m) ? (
                          <small>같음</small>
                        ) : best ? (
                          <small className="compare-win">최고</small>
                        ) : (
                          <small>−{m.diff(diff)}</small>
                        ))}
                    </td>
                  );
                })}
              </tr>
            ))}
            {ok.length > 1 && (
              <tr className="compare-strengths">
                <th scope="row">앞서는 항목</th>
                {rows.map((r) =>
                  r.ev.ok ? (
                    <td key={r.deck.id}>{strengths(r.ev.deck).join(", ") || "-"}</td>
                  ) : null,
                )}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="hint">
        초록색이 그 항목에서 가장 높은 덱이에요. 이벤트 포인트는 이벤트 보너스와 점수(종합력·스킬)를 모두 반영한 값이라, 이벤트를
        달릴 때는 이벤트 포인트가 높은 덱이 가장 좋아요. 점수만 중요할 때(챌린지 라이브 등)는 예상 점수를 보세요.
      </p>
    </div>
  );
}
