"use client";
// 메인 화면: 처음 온 사람이 할 일을 3단계로 보여 주고, 다음에 누를 버튼 하나를 크게 보여 줌
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadStore } from "@/lib/presets";
import { regionHref, type Region } from "@/lib/region";

/** 덱 편성 도우미에서 덱을 한 번이라도 찾았는지 (DeckHelper가 기록) */
export const deckFoundKey = (region: Region) => `sekai-deck-kr:deck-found:${region}`;

/** 덱을 짜는 데 필요한 최소 카드 수 */
const MIN_CARDS = 5;

type Progress = { cards: number; growth: number; rough: boolean; deckFound: boolean };

export default function StartSteps({
  region,
  event,
}: {
  region: Region;
  /** 지금 진행 중인 이벤트 (없으면 null) */
  event: { name: string; bonus: string } | null;
}) {
  const href = (p: string) => regionHref(region, p);
  const [p, setP] = useState<Progress | null>(null);

  useEffect(() => {
    try {
      const { presets, activeId } = loadStore();
      const active = presets.find((x) => x.id === activeId) ?? presets[0];
      const g = active?.growth;
      const growth =
        Object.keys(active?.characterRanks ?? {}).length +
        Object.keys(g?.areaItems ?? {}).length +
        Object.keys(g?.gates ?? {}).length +
        Object.keys(g?.honors ?? {}).length;
      let deckFound = false;
      try {
        deckFound = localStorage.getItem(deckFoundKey(region)) === "1";
      } catch {
        // 저장소를 못 쓰면 모르는 것으로
      }
      setP({ cards: Object.keys(active?.cards ?? {}).length, growth, rough: Boolean(g?.rough), deckFound });
    } catch {
      setP({ cards: 0, growth: 0, rough: false, deckFound: false });
    }
  }, [region]);

  const cardsDone = (p?.cards ?? 0) >= MIN_CARDS;
  const growthDone = (p?.growth ?? 0) > 0;
  const deckDone = p?.deckFound ?? false;
  // 지금 할 단계: 카드 → 덱 (내실은 건너뛰어도 됨)
  const next: 1 | 3 = cardsDone ? 3 : 1;

  return (
    <>
      <section className="quick" aria-labelledby="quick-title">
        <div className="quick-body">
          <p className="quick-label">{event ? "지금 진행 중인 이벤트" : "이벤트 덱 찾기"}</p>
          <h2 id="quick-title">{event ? event.name : "이벤트를 골라 덱을 찾아요"}</h2>
          {event?.bonus && <p className="quick-bonus">보너스 {event.bonus}</p>}
        </div>
        {p === null ? (
          <span className="quick-btn placeholder" aria-hidden="true" />
        ) : cardsDone ? (
          <Link href={href("/deck")} className="quick-btn">
            {event ? "이 이벤트 덱 바로 찾기" : "덱 찾으러 가기"} →
          </Link>
        ) : (
          <Link href={href("/cards")} className="quick-btn">
            먼저 내 카드 {MIN_CARDS}장 넣기 →
          </Link>
        )}
      </section>

      <ol className="steps" aria-label="시작하는 순서">
        <li className={`step${cardsDone ? " done" : ""}${p && next === 1 ? " now" : ""}`}>
          <Link href={href("/cards")} className="step-link">
            <span className="step-no" aria-hidden="true">
              {cardsDone ? "✓" : 1}
            </span>
            <span className="step-body">
              <span className="step-title">내 카드 넣기</span>
              <span className="step-desc">게임 카드 목록을 캡처해서 올리면 한 번에 들어가요.</span>
              <span className="step-state">
                {p === null
                  ? " "
                  : p.cards === 0
                    ? "아직 넣은 카드가 없어요"
                    : cardsDone
                      ? `${p.cards}장 넣었어요`
                      : `${p.cards}장 넣었어요 · ${MIN_CARDS - p.cards}장 더 필요해요`}
              </span>
            </span>
          </Link>
        </li>
        <li className={`step optional${growthDone ? " done" : ""}`}>
          <Link href={href("/growth")} className="step-link">
            <span className="step-no" aria-hidden="true">
              {growthDone ? "✓" : 2}
            </span>
            <span className="step-body">
              <span className="step-title">
                내실 넣기 <span className="step-tag">건너뛰어도 돼요</span>
              </span>
              <span className="step-desc">캐릭터 랭크·에어리어 아이템 등. 넣으면 포인트 숫자가 실제와 더 가까워져요.</span>
              <span className="step-state">{p === null
                  ? " "
                  : growthDone
                    ? p.rough
                      ? "대충 입력했어요"
                      : "입력했어요"
                    : "모르겠으면 '대충 채우기'로 금방 넣을 수 있어요"}</span>
            </span>
          </Link>
        </li>
        <li className={`step${deckDone ? " done" : ""}${p && next === 3 ? " now" : ""}`}>
          <Link href={href("/deck")} className="step-link">
            <span className="step-no" aria-hidden="true">
              {deckDone ? "✓" : 3}
            </span>
            <span className="step-body">
              <span className="step-title">덱 찾기</span>
              <span className="step-desc">이벤트와 곡을 고르면 가장 좋은 덱 5장을 골라 줘요.</span>
              <span className="step-state">
                {p === null ? " " : deckDone ? "덱을 찾아봤어요" : cardsDone ? "이제 찾을 수 있어요!" : "카드를 먼저 넣어 주세요"}
              </span>
            </span>
          </Link>
        </li>
      </ol>
    </>
  );
}
