"use client";
// 메인 화면: 진행 중인 이벤트 바로가기 + 메뉴 3개 (보유 카드 체크하기 · 내실 · 기능)
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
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

      <div className="home-menu">
        <Link
          href={href("/cards")}
          className={`menu-card${cardsDone ? " done" : ""}${p && !cardsDone ? " now" : ""}`}
          style={{ "--accent": "var(--cute)" } as CSSProperties}
        >
          <span className="menu-top">
            <span className="menu-icon" aria-hidden="true">
              <Icon name="cards" />
            </span>
            <span className="menu-arrow" aria-hidden="true">
              →
            </span>
          </span>
          <span className="menu-title">보유 카드 체크하기</span>
          <span className="menu-desc">게임 카드 목록을 캡처해서 올리면 내 카드가 한 번에 들어가요.</span>
          <span className="menu-state">
            {p === null
              ? " "
              : p.cards === 0
                ? "아직 넣은 카드가 없어요"
                : cardsDone
                  ? `✓ ${p.cards}장 넣었어요`
                  : `${p.cards}장 넣었어요 · ${MIN_CARDS - p.cards}장 더 필요해요`}
          </span>
        </Link>

        <Link
          href={href("/growth")}
          className={`menu-card${growthDone ? " done" : ""}`}
          style={{ "--accent": "var(--pure)" } as CSSProperties}
        >
          <span className="menu-top">
            <span className="menu-icon" aria-hidden="true">
              <Icon name="growth" />
            </span>
            <span className="menu-arrow" aria-hidden="true">
              →
            </span>
          </span>
          <span className="menu-title">내실</span>
          <span className="menu-desc">캐릭터 랭크·에어리어 아이템 등. 넣으면 포인트 숫자가 실제와 더 가까워져요.</span>
          <span className="menu-state">
            {p === null
              ? " "
              : growthDone
                ? p.rough
                  ? "✓ 대충 입력했어요"
                  : "✓ 입력했어요"
                : "모르겠으면 '대충 채우기'로 금방 넣을 수 있어요"}
          </span>
        </Link>

        <section
          className="menu-card menu-group"
          aria-labelledby="menu-features"
          style={{ "--accent": "var(--mysterious)" } as CSSProperties}
        >
          <span className="menu-top">
            <span className="menu-icon" aria-hidden="true">
              <Icon name="tools" />
            </span>
          </span>
          <h2 id="menu-features" className="menu-title">
            기능
          </h2>
          <Link href={href("/deck")} className="menu-sub" style={{ "--accent": "var(--cool)" } as CSSProperties}>
            <span className="menu-sub-icon" aria-hidden="true">
              <Icon name="deck" />
            </span>
            <span className="menu-sub-body">
              <span className="menu-sub-title">덱 편성 도우미</span>
              <span className="menu-desc">이벤트와 곡을 고르면 가장 좋은 덱 5장을 골라 줘요.</span>
              {p !== null && (
                <span className={`menu-sub-state${deckDone ? " done" : ""}`}>
                  {deckDone ? "✓ 덱을 찾아봤어요" : cardsDone ? "이제 찾을 수 있어요!" : "카드를 먼저 넣어 주세요"}
                </span>
              )}
            </span>
            <span className="menu-arrow" aria-hidden="true">
              →
            </span>
          </Link>
          <Link href={href("/shift")} className="menu-sub" style={{ "--accent": "var(--happy)" } as CSSProperties}>
            <span className="menu-sub-icon" aria-hidden="true">
              <Icon name="shift" />
            </span>
            <span className="menu-sub-body">
              <span className="menu-sub-title">시프트 짜기</span>
              <span className="menu-desc">가능 시간과 실스업을 넣으면 이벤트 시프트를 자동으로 짜 줘요.</span>
            </span>
            <span className="menu-arrow" aria-hidden="true">
              →
            </span>
          </Link>
        </section>
      </div>
    </>
  );
}

/** 메뉴 아이콘 (선 아이콘) */
function Icon({ name }: { name: "cards" | "growth" | "tools" | "deck" | "shift" }) {
  const paths: Record<typeof name, React.ReactNode> = {
    cards: (
      <>
        <rect x="7" y="3" width="12" height="16" rx="2" />
        <path d="M5 6.5v12A2.5 2.5 0 0 0 7.5 21H15" />
        <path d="m11 9 1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3" />
      </>
    ),
    growth: (
      <>
        <path d="M4 20h16" />
        <path d="M7 16v-4M12 16V8M17 16V5" />
      </>
    ),
    tools: (
      <>
        <rect x="4" y="4" width="7" height="7" rx="1.5" />
        <rect x="13" y="4" width="7" height="7" rx="1.5" />
        <rect x="4" y="13" width="7" height="7" rx="1.5" />
        <rect x="13" y="13" width="7" height="7" rx="1.5" />
      </>
    ),
    deck: (
      <>
        <rect x="3" y="7" width="4" height="10" rx="1" />
        <rect x="8" y="5" width="4" height="12" rx="1" />
        <rect x="13" y="7" width="4" height="10" rx="1" />
        <path d="M19 9v6M3 20h18" />
      </>
    ),
    shift: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4M8 14h3M8 17h6" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
}
