"use client";
// 목표 덱 가이드라인: 헬퍼 덱(실스업이 가장 높은 덱)과 앵콜 덱(속성별 종합력이 가장 높은 덱) 길잡이 (계산은 lib/guide.ts)

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { EventOption } from "@/lib/events";
import type { EncoreGuideResult, GuideAttr, GuideDeck, GuideWay, HelperGuideResult } from "@/lib/guide";
import type { CardView, MasterSnapshot } from "@/lib/master";
import { emptyGrowth } from "@/lib/presets";
import { regionHref, regionOfPath } from "@/lib/region";
import Term from "../Term";
import { usePresets } from "../usePresets";
import { computeDecks } from "../deck/compute";
import { fmtInt, fmtSkill } from "../deck/deckUtil";

/** 목표값과 유닛을 이 브라우저에 기억 */
const GUIDE_KEY = "sekai-deck-kr:guide";

type Done =
  | { kind: "helper"; result: HelperGuideResult; presetName: string; at: number }
  | { kind: "encore"; result: EncoreGuideResult; presetName: string; at: number };

const ATTR_LABEL: Record<GuideAttr, string> = {
  cute: "큐트",
  cool: "쿨",
  pure: "퓨어",
  happy: "해피",
  mysterious: "미스테리어스",
};

export default function GuideHelper({ snapshot, events }: { snapshot: MasterSnapshot; events: EventOption[] }) {
  const { ready, presets, active, selectPreset } = usePresets();
  const region = regionOfPath(usePathname());
  const href = (p: string) => regionHref(region, p);
  const cardById = useMemo(() => new Map(snapshot.cards.map((c) => [c.id, c])), [snapshot.cards]);
  const charName = useMemo(() => new Map(snapshot.characters.map((c) => [c.id, c.name])), [snapshot.characters]);

  // 계산 기준 이벤트: 진행 중인 이벤트 → 가장 최근 이벤트 (출시된 카드 기준과 이벤트 설정에만 씀)
  const baseEvent = useMemo(() => {
    const current = events.find((e) => e.status === "current");
    if (current) return current;
    return [...events].filter((e) => e.status === "past").sort((a, b) => b.startAt - a.startAt)[0] ?? events[0];
  }, [events]);

  const [target, setTarget] = useState("");
  // 헬퍼 덱 유닛 ("" = 유닛 없음)
  const [unit, setUnit] = useState("");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(GUIDE_KEY) ?? "null");
      if (raw && typeof raw === "object") {
        setTarget(String(raw.target ?? ""));
        setUnit(String(raw.unit ?? ""));
      }
    } catch {
      // 처음 값으로
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(GUIDE_KEY, JSON.stringify({ target, unit }));
    } catch {
      // 무시
    }
  }, [target, unit, loaded]);

  const [loading, setLoading] = useState<"helper" | "encore" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const targetValue = Number(target);
  const targetOk = target !== "" && Number.isFinite(targetValue) && targetValue > 0 && targetValue <= 1000;
  const owned = active?.cards ?? {};
  const ownedCount = Object.keys(owned).length;

  const run = async (kind: "helper" | "encore") => {
    if (!active || !baseEvent) return;
    setLoading(kind);
    setError(null);
    try {
      const result = await computeDecks({
        eventId: baseEvent.id,
        liveType: "multi",
        musicId: 74,
        difficulty: "expert",
        cards: active.cards,
        characterRanks: active.characterRanks ?? {},
        growth: { ...emptyGrowth(), ...active.growth },
        guide: { target: targetOk ? targetValue : null, encore: kind === "encore", unit: unit || null },
        region,
      });
      if (kind === "encore") {
        if (!result.encoreGuide) throw new Error("앵콜 덱을 계산하지 못했어요. 잠시 후 다시 시도해 주세요.");
        setDone({ kind, result: result.encoreGuide, presetName: active.name, at: Date.now() });
      } else {
        if (!result.guide) throw new Error("가이드라인을 계산하지 못했어요. 잠시 후 다시 시도해 주세요.");
        setDone({ kind, result: result.guide, presetName: active.name, at: Date.now() });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(null);
    }
  };

  if (!ready) return <main className="page" />;

  return (
    <main className="page guide">
      <header className="masthead">
        <h1>목표 덱 가이드라인</h1>
        <p className="sub">
          내 카드로 실스업이 가장 높은 헬퍼 덱과, 속성별로 종합력이 가장 높은 앵콜 덱을 찾아 줘요. 더 높일 수 있는 방법도 알려 줘요.
        </p>
      </header>

      {ownedCount < 5 ? (
        <section className="notice">
          <p>
            {active ? `"${active.name}" 프리셋에 체크한 카드가 ${ownedCount}장입니다. ` : ""}덱을 짜려면 5장 이상 필요해요. 먼저
            가진 카드를 체크해 주세요.
          </p>
          <Link href={href("/cards")} className="button-link">
            보유 카드 체크하러 가기
          </Link>
        </section>
      ) : (
        <>
          <form
            className="guide-form"
            onSubmit={(e) => {
              e.preventDefault();
              run("helper");
            }}
          >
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
            <label className="field guide-target">
              <span>
                <Term k="effectiveSkill" label="목표 실스업 (선택)" />
              </span>
              <span className="guide-unit">
                <input
                  inputMode="decimal"
                  value={target}
                  placeholder="예: 250"
                  onChange={(e) => setTarget(e.target.value.replace(/[^\d.]/g, ""))}
                  aria-invalid={target !== "" && !targetOk}
                />
                %
              </span>
            </label>
            <label className="field">
              <span>유닛</span>
              <select className="guide-unit-select" value={unit} onChange={(e) => setUnit(e.target.value)}>
                <option value="">유닛 없음</option>
                {snapshot.units.map((u) => (
                  <option key={u.unit} value={u.unit}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="guide-run" disabled={(target !== "" && !targetOk) || loading !== null}>
              {loading === "helper" ? "계산 중…" : "헬퍼덱 계산"}
            </button>
            <button type="button" className="guide-encore-run" disabled={loading !== null} onClick={() => run("encore")}>
              {loading === "encore" ? "계산 중…" : "앵콜덱 계산"}
            </button>
          </form>
          <p className="hint">
            &quot;헬퍼덱 계산&quot;은 종합력은 보지 않고 실스업(리더 스킬 + 나머지 4장 스킬 합 × 0.2)이 가장 높은 덱을 찾아요.
            &quot;앵콜덱 계산&quot;은 속성마다 종합력이 가장 높은 덱을 찾아요. 유닛을 고르면 두 계산 모두 그 유닛 카드로만 짜요(버추얼
            싱어는 지원 유닛 기준). 목표 실스업은 적지 않아도 돼요. 보유 카드·스킬 레벨·캐릭터 랭크·내실은 &quot;
            {active?.name}&quot; 프리셋 값으로 계산해요.
          </p>

          {loading && (
            <p className="hint" role="status">
              여러 덱을 비교하고 있어요. 카드가 많으면 몇 초에서 십몇 초 걸릴 수 있어요.
            </p>
          )}
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          {done && !loading && done.kind === "helper" && (
            <HelperView
              done={done}
              cardById={cardById}
              charName={charName}
              owned={owned}
              unitName={snapshot.units.find((u) => u.unit === done.result.unit)?.name ?? null}
            />
          )}
          {done && !loading && done.kind === "encore" && (
            <EncoreView
              key={done.at}
              done={done}
              cardById={cardById}
              charName={charName}
              owned={owned}
              unitName={snapshot.units.find((u) => u.unit === done.result.unit)?.name ?? null}
            />
          )}
        </>
      )}
    </main>
  );
}

/** 헬퍼 덱: 실스업이 가장 높은 덱, 여러 대안, 더 높이는 방법 */
function HelperView({
  done,
  cardById,
  charName,
  owned,
  unitName,
}: {
  done: Extract<Done, { kind: "helper" }>;
  cardById: Map<number, CardView>;
  charName: Map<number, string>;
  owned: Record<number, { skillLevel?: number; masterRank: number }>;
  unitName: string | null;
}) {
  const g = done.result;
  const cardLabel = (id: number) => {
    const c = cardById.get(id);
    return c ? `${charName.get(c.characterId) ?? ""} 「${c.title}」` : `카드 ${id}`;
  };
  const view = (key: string, deck: GuideDeck, label: string, opts: Partial<DeckViewOpts> & { compare?: GuideDeck } = {}) => (
    <DeckView
      key={key}
      deck={deck}
      label={label}
      target={g.target}
      compare={opts.compare}
      cardById={cardById}
      charName={charName}
      owned={owned}
      main={opts.main}
      marks={opts.marks}
      levels={opts.levels}
    />
  );
  const best = g.best.effectiveSkill;
  const upTop = g.upgrades[0]?.deck.effectiveSkill;
  const reachedNow = g.target !== null && best >= g.target - 1e-9;

  return (
    <section className="guide-result" aria-label="헬퍼 덱 결과">
      <div className={`guide-banner${g.target === null || reachedNow ? " ok" : " miss"}`}>
        <p>
          <strong>
            {unitName ? `${unitName} 카드로 ` : "지금 카드로 "}만들 수 있는 가장 높은 실스업은 {fmtSkill(best)}%예요.
          </strong>{" "}
          {g.target !== null &&
            (reachedNow
              ? `목표 ${fmtSkill(g.target)}%를 채워요.`
              : `목표 ${fmtSkill(g.target)}%까지 ${fmtSkill(g.target - best)}% 부족해요.`)}
          {upTop !== undefined && ` 아래 방법을 쓰면 최대 ${fmtSkill(upTop)}%까지 올릴 수 있어요.`}
        </p>
      </div>

      <h2 className="guide-h">실스업 최고 덱</h2>
      <div className="guide-decks">{view("best", g.best, "실스업 최고", { main: true })}</div>

      {g.alternatives.length > 0 && (
        <>
          <h2 className="guide-h">여러 대안</h2>
          <p className="hint">
            실스업이 높은 다른 카드 조합이에요. 최고 덱의 카드를 다른 덱에서 쓰고 있을 때 골라 보세요. 숫자 옆 차이는 최고 덱과
            비교한 값이에요.
          </p>
          <div className="guide-decks">
            {g.alternatives.map((d, i) => view(`a${i}`, d, `대안 ${i + 1}`, { compare: g.best }))}
          </div>
        </>
      )}

      <h2 className="guide-h">더 높이는 방법</h2>
      {g.upgrades.length === 0 ? (
        <p className="hint">
          스킬 레벨·캐릭터 랭크를 올리거나 프리셋에 없는 카드 한 장을 얻어도 지금보다 높아지지 않아요. 지금 덱이 최선이에요.
        </p>
      ) : (
        <ol className="guide-ways">
          {g.upgrades.map((w, i) => (
            <li key={i} className="guide-way">
              <WayText way={w} cardLabel={cardLabel} charName={charName} />
              {view(`w${i}`, w.deck, "이렇게 하면", { ...wayOpts(w), compare: g.best })}
            </li>
          ))}
        </ol>
      )}
      <p className="hint guide-foot">
        &quot;{done.presetName}&quot; 프리셋 기준{unitName ? `, ${unitName} 카드만` : ""}. 카드 레벨은 최대, 프리셋에 없는 카드는 특훈
        완료·마스터 랭크 0으로 얻었다고 계산했어요.
      </p>
    </section>
  );
}

/** 속성별 앵콜 덱 */
function EncoreView({
  done,
  cardById,
  charName,
  owned,
  unitName,
}: {
  done: Extract<Done, { kind: "encore" }>;
  cardById: Map<number, CardView>;
  charName: Map<number, string>;
  owned: Record<number, { skillLevel?: number; masterRank: number }>;
  unitName: string | null;
}) {
  const g = done.result;
  const made = g.attrs.filter((a) => a.best);
  // 처음 보여 줄 속성: 종합력이 가장 높은 속성
  const first = [...made].sort((a, b) => b.best!.power - a.best!.power)[0]?.attr ?? g.attrs[0].attr;
  const [pick, setPick] = useState<GuideAttr>(first);
  const cur = g.attrs.find((a) => a.attr === pick) ?? g.attrs[0];
  // 실스업이 가장 높은 덱 (대안의 마지막) 과 그 사이 대안
  const topSkill = cur.better.length > 0 ? cur.better[cur.better.length - 1] : null;
  const middle = cur.better.slice(0, -1);
  const view = (key: string, deck: GuideDeck, label: string, main = false, compare?: GuideDeck) => (
    <DeckView
      key={key}
      deck={deck}
      label={label}
      target={g.target}
      compare={compare}
      cardById={cardById}
      charName={charName}
      owned={owned}
      main={main}
    />
  );

  return (
    <section className="guide-result" aria-label="앵콜 덱 결과">
      <h2 className="guide-h">{unitName ? `${unitName} ` : ""}속성별 앵콜 덱</h2>
      <p className="hint">
        앵콜은 멀티 라이브에서 5명 중 종합력이 가장 높은 사람이 맡아요. 속성마다 그 속성{unitName ? `의 ${unitName}` : ""} 카드
        5장으로 종합력이 가장 높은 덱이고, 종합력이 같다면 실스업이 높은 덱이에요.
      </p>
      <table className="guide-attr-table">
        <thead>
          <tr>
            <th scope="col">속성</th>
            <th scope="col">종합력</th>
            <th scope="col">실스업</th>
            <th scope="col">대안 실스업 최고</th>
          </tr>
        </thead>
        <tbody>
          {g.attrs.map((a) => (
            <tr
              key={a.attr}
              className={`attr-border-${a.attr}${a.attr === pick ? " on" : ""}`}
              onClick={() => a.best && setPick(a.attr)}
            >
              <th scope="row">
                <button type="button" className="guide-attr-btn" disabled={!a.best} onClick={() => setPick(a.attr)}>
                  <span className="guide-attr-dot" aria-hidden="true" />
                  {ATTR_LABEL[a.attr]}
                </button>
              </th>
              {a.best ? (
                <>
                  <td>{fmtInt(a.best.power)}</td>
                  <td>
                    {fmtSkill(a.best.effectiveSkill)}%
                    {a.best.skillUps && <span className="guide-up-badge">스킬 Lv 4</span>}
                  </td>
                  <td>
                    {a.better.length > 0 ? (
                      <>
                        {fmtSkill(a.better[a.better.length - 1].effectiveSkill)}%{" "}
                        <small>(종합력 {fmtInt(a.better[a.better.length - 1].power)})</small>
                      </>
                    ) : (
                      "-"
                    )}
                  </td>
                </>
              ) : (
                <td colSpan={3} className="guide-muted">
                  이 속성{unitName ? `의 ${unitName}` : ""} 카드의 캐릭터가 {a.characters}명이라 덱을 못 만들어요
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {cur.best && (
        <>
          <h2 className="guide-h">
            <span className={`guide-attr-chip attr-border-${cur.attr}`}>{ATTR_LABEL[cur.attr]}</span> 앵콜 덱
          </h2>
          <p className="hint">
            {topSkill
              ? "종합력이 가장 높은 덱과 실스업이 가장 높은 덱이에요. 실스업 최고 덱 숫자 옆 차이는 종합력 최고 덱과 비교한 값이에요."
              : "이 덱이 종합력과 실스업 모두 가장 높아요."}
          </p>
          {cur.best.skillUps && cur.current && (
            <div className="guide-banner miss guide-up-note">
              <p>
                <strong>스킬 레벨을 4로 올리면 이 덱이 가장 좋은 앵콜 덱이 돼요.</strong> 종합력은 그대로이고 실스업이{" "}
                {fmtSkill(cur.current.effectiveSkill)}% → {fmtSkill(cur.best.effectiveSkill)}%로 올라요.
              </p>
              <ul className="guide-changes">
                {cur.best.skillUps.map((u) => {
                  const c = cardById.get(u.cardId);
                  return (
                    <li key={u.cardId}>
                      {c ? `${charName.get(c.characterId) ?? ""} 「${c.title}」` : `카드 ${u.cardId}`} 스킬 레벨 {u.from} →{" "}
                      <strong>{u.to}</strong>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="guide-decks">
            {view("best", cur.best, topSkill ? (cur.best.skillUps ? "종합력 최고 (스킬 Lv 4)" : "종합력 최고") : "종합력·실스업 최고", true)}
            {topSkill && view("topSkill", topSkill, topSkill.skillUps ? "실스업 최고 (스킬 Lv 4)" : "실스업 최고", false, cur.best)}
          </div>
          {cur.current && (
            <>
              <h2 className="guide-h">지금 그대로라면</h2>
              <p className="hint">스킬 레벨을 올리지 않고 지금 바로 만들 수 있는 가장 좋은 앵콜 덱이에요.</p>
              <div className="guide-decks">{view("now", cur.current, "지금 그대로")}</div>
            </>
          )}
          {middle.length > 0 && (
            <>
              <h2 className="guide-h">중간 대안</h2>
              <p className="hint">
                종합력과 실스업 사이에서 고를 수 있는 덱이에요. 숫자 옆 차이는 종합력 최고 덱과 비교한 값이에요
                {cur.best.skillUps ? "(스킬 레벨을 4로 올렸다고 계산했어요)" : ""}. 같은 방의 다른 사람보다 종합력이 여전히
                높다면 실스업이 높은 덱으로 앵콜을 맡는 게 더 좋아요.
              </p>
              <div className="guide-decks">
                {middle.map((d, i) => view(`b${i}`, d, `대안 ${i + 1}`, false, cur.best!))}
              </div>
            </>
          )}
          {cur.newCards && cur.newCards.length > 0 && (
            <>
              <h2 className="guide-h">프리셋에 없는 카드 얻기</h2>
              <p className="hint">
                아직 없는 카드를 얻으면 더 좋은 앵콜 덱이 되는 경우예요. 새 카드는 특훈·마스터 랭크 0으로 얻었다고 치고, 새 카드와
                덱의 다른 카드 스킬 레벨을 모두 4로 올렸을 때로 계산했어요.
              </p>
              <ul className="guide-ways">
                {cur.newCards.map((n) => {
                  const c = cardById.get(n.cardId);
                  const name = c ? `${charName.get(c.characterId) ?? ""} 「${c.title}」` : `카드 ${n.cardId}`;
                  return (
                    <li key={n.cardId} className="guide-way">
                      <div className="guide-way-text">
                        <h3>{name}</h3>
                        {n.power && (
                          <p>
                            얻고 스킬 레벨을 4로 올리면 종합력이 <strong>{fmtInt(n.power.power)}</strong>까지 올라요. (스킬 레벨만 올렸을 때 최고{" "}
                            {fmtInt(n.basePower)})
                          </p>
                        )}
                        {n.skill && (
                          <p>
                            얻고 스킬 레벨을 4로 올리면 실스업이 <strong>{fmtSkill(n.skill.effectiveSkill)}%</strong>까지 올라요. (스킬 레벨만
                            올렸을 때 최고 {fmtSkill(n.baseSkill)}%)
                          </p>
                        )}
                      </div>
                      <div className="guide-decks">
                        {n.power && view(`np${n.cardId}`, n.power, "종합력 최고")}
                        {n.skill && view(`ns${n.cardId}`, n.skill, "실스업 최고")}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
      <p className="hint guide-foot">
        &quot;{done.presetName}&quot; 프리셋 기준{unitName ? `, ${unitName} 카드만` : ""}. 카드 레벨은 최대로 계산했어요.
      </p>
    </section>
  );
}

/** 방법 하나의 설명 */
function WayText({
  way,
  cardLabel,
  charName,
}: {
  way: GuideWay;
  cardLabel: (id: number) => string;
  charName: Map<number, string>;
}) {
  const skillList = (list: { cardId: number; from: number; to: number }[]) => (
    <ul className="guide-changes">
      {list.map((c) => (
        <li key={c.cardId}>
          {cardLabel(c.cardId)} 스킬 레벨 {c.from} → <strong>{c.to}</strong>
        </li>
      ))}
    </ul>
  );
  const rankList = (list: { characterId: number; from: number; to: number }[]) => (
    <ul className="guide-changes">
      {list.map((c) => (
        <li key={c.characterId}>
          {charName.get(c.characterId)} 캐릭터 랭크 {c.from} → <strong>{c.to}</strong> 이상
        </li>
      ))}
    </ul>
  );
  const trainList = (ids: number[]) => (
    <ul className="guide-changes">
      {ids.map((id) => (
        <li key={id}>
          {cardLabel(id)} <strong>특훈</strong>
        </li>
      ))}
    </ul>
  );
  switch (way.kind) {
    case "skillLevel":
      return (
        <div className="guide-way-text">
          <h3>스킬 레벨 올리기</h3>
          {skillList(way.changes)}
        </div>
      );
    case "characterRank":
      return (
        <div className="guide-way-text">
          <h3>캐릭터 랭크 올리기</h3>
          {rankList(way.changes)}
        </div>
      );
    case "training":
      return (
        <div className="guide-way-text">
          <h3>특훈하기</h3>
          {trainList(way.cards)}
        </div>
      );
    case "both":
      return (
        <div className="guide-way-text">
          <h3>{[way.train?.length && "특훈", way.skill.length && "스킬 레벨", way.rank.length && "캐릭터 랭크"].filter(Boolean).join("·")} 함께 올리기</h3>
          {way.train && way.train.length > 0 && trainList(way.train)}
          {way.skill.length > 0 && skillList(way.skill)}
          {way.rank.length > 0 && rankList(way.rank)}
        </div>
      );
    case "newCard":
      return (
        <div className="guide-way-text">
          <h3>프리셋에 없는 카드 얻기</h3>
          <p>
            <strong>{cardLabel(way.cardId)}</strong> 카드를{" "}
            {way.needSkillLevel <= 1
              ? `얻기만 해도 ${fmtSkill(way.effectiveAt1)}%가 돼요.${
                  way.effectiveAtMax && way.effectiveAtMax > way.effectiveAt1 + 1e-6
                    ? ` 스킬 레벨 4까지 올리면 ${fmtSkill(way.effectiveAtMax)}%예요.`
                    : ""
                }`
              : `얻고 스킬 레벨을 4까지 올리면 ${fmtSkill(way.effectiveAtMax ?? way.deck.effectiveSkill)}%가 돼요. (스킬 레벨 1이면 ${fmtSkill(way.effectiveAt1)}%)`}
          </p>
          {way.full && (
            <>
              <p className="guide-way-more">
                덱의 다른 카드도 함께 키우면 최대 <strong>{fmtSkill(way.full.effectiveSkill)}%</strong>예요. 아래 덱은 이 상태예요.
              </p>
              {way.full.train.length > 0 && trainList(way.full.train)}
              {way.full.skill.length > 0 && skillList(way.full.skill)}
              {way.full.rank.length > 0 && rankList(way.full.rank)}
            </>
          )}
        </div>
      );
  }
}

/** 비교한 차이: +는 초록, -는 주황, 0은 표시 안 함 */
function Delta({ v, fmt }: { v: number; fmt: (n: number) => string }) {
  if (Math.abs(v) < 1e-6) return null;
  return <small className={v > 0 ? "up" : "down"}> {v > 0 ? `+${fmt(v)}` : fmt(v)}</small>;
}

type DeckViewOpts = {
  main: boolean;
  /** 바뀐 카드 표시: 카드 번호 → 배지 글자 */
  marks: Record<number, string>;
  /** 화면에 보일 스킬 레벨 (방법을 적용했을 때) */
  levels: Record<number, number>;
};

function wayOpts(w: GuideWay): Partial<DeckViewOpts> {
  switch (w.kind) {
    case "skillLevel":
      return {
        marks: Object.fromEntries(w.changes.map((c) => [c.cardId, `Lv ${c.from}→${c.to}`])),
        levels: Object.fromEntries(w.changes.map((c) => [c.cardId, c.to])),
      };
    case "training":
      return { marks: Object.fromEntries(w.cards.map((id) => [id, "특훈"])) };
    case "both": {
      const marks: Record<number, string> = Object.fromEntries(w.skill.map((c) => [c.cardId, `Lv ${c.from}→${c.to}`]));
      for (const id of w.train ?? []) marks[id] = marks[id] ? `특훈 · ${marks[id]}` : "특훈";
      return { marks, levels: Object.fromEntries(w.skill.map((c) => [c.cardId, c.to])) };
    }
    case "newCard": {
      if (!w.full) return { marks: { [w.cardId]: "새 카드" }, levels: { [w.cardId]: w.needSkillLevel } };
      // 함께 키운 상태: 바꿔야 하는 카드 모두 표시
      const marks: Record<number, string> = Object.fromEntries(w.full.skill.map((c) => [c.cardId, `Lv ${c.from}→${c.to}`]));
      for (const id of w.full.train) marks[id] = marks[id] ? `특훈 · ${marks[id]}` : "특훈";
      marks[w.cardId] = marks[w.cardId] ? `새 카드 · ${marks[w.cardId]}` : "새 카드";
      const levels: Record<number, number> = { [w.cardId]: 1, ...Object.fromEntries(w.full.skill.map((c) => [c.cardId, c.to])) };
      return { marks, levels };
    }
    default:
      return {};
  }
}

function DeckView({
  deck,
  label,
  target,
  cardById,
  charName,
  owned,
  main = false,
  marks = {},
  levels = {},
  compare,
}: {
  deck: GuideDeck;
  label: string;
  /** 목표 실스업 (없으면 차이를 보이지 않음) */
  target: number | null;
  /** 비교할 덱 (앵콜 대안: 추천 덱과의 차이) */
  compare?: GuideDeck;
  cardById: Map<number, CardView>;
  charName: Map<number, string>;
  owned: Record<number, { skillLevel?: number; masterRank: number }>;
} & Partial<DeckViewOpts>) {
  const diff = target === null ? null : deck.effectiveSkill - target;
  // 스킬 레벨을 올려야 하는 덱(앵콜 덱)은 그 카드를 표시
  if (deck.skillUps && Object.keys(marks).length === 0) {
    marks = Object.fromEntries(deck.skillUps.map((u) => [u.cardId, `Lv ${u.from}→${u.to}`]));
    levels = Object.fromEntries(deck.skillUps.map((u) => [u.cardId, u.to]));
    if (deck.newCard) marks[deck.newCard] = marks[deck.newCard] ? `새 카드 · ${marks[deck.newCard]}` : "새 카드";
  }
  return (
    <article className={`guide-deck${main ? " main" : ""}`}>
      <header className="guide-deck-head">
        <span className="guide-deck-label">{label}</span>
        <span className="guide-deck-skill">
          실스업 <strong>{fmtSkill(deck.effectiveSkill)}%</strong>
          {diff !== null && (
            <small className={diff >= -1e-9 ? "up" : "down"}>
              {diff >= -1e-9 ? `목표 +${fmtSkill(diff)}` : `목표 ${fmtSkill(diff)}`}
            </small>
          )}
          {compare && <Delta v={deck.effectiveSkill - compare.effectiveSkill} fmt={fmtSkill} />}
        </span>
        <span className="guide-deck-power">
          종합력 <strong>{fmtInt(deck.power)}</strong>
          {compare && <Delta v={deck.power - compare.power} fmt={fmtInt} />}
        </span>
      </header>
      <ol className="guide-cards">
        {deck.cards.map((dc, i) => {
          const c = cardById.get(dc.cardId);
          const lv = levels[dc.cardId] ?? owned[dc.cardId]?.skillLevel ?? 1;
          return (
            <li key={dc.cardId} className={`guide-card attr-border-${c?.attr ?? "cute"}${marks[dc.cardId] ? " marked" : ""}`}>
              {i === 0 && <span className="leader">리더</span>}
              {marks[dc.cardId] && <span className="guide-mark">{marks[dc.cardId]}</span>}
              {c && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.thumbTrained ?? c.thumbNormal} alt="" width={96} height={96} loading="lazy" />
              )}
              <span className="guide-card-name">{c ? charName.get(c.characterId) : dc.cardId}</span>
              <span className="guide-card-title" title={c?.title}>
                {c?.title}
              </span>
              <span className="guide-card-meta">
                스킬 <strong>{fmtSkill(dc.skillScoreUp)}%</strong>
              </span>
              <span className="guide-card-meta">
                Lv {lv} · 마랭 {dc.masterRank}
              </span>
            </li>
          );
        })}
      </ol>
    </article>
  );
}
