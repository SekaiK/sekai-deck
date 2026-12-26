"use client";
// 메인 화면: 메뉴 4개 — 덱 편성(보유 카드 체크 · 내실 · 덱 편성 도우미), 시프트 짜기, 이벤트 랭킹판, 완덱 표
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { loadStore } from "@/lib/presets";
import { regionHref, type Region } from "@/lib/region";
import { TutorialStartButton } from "./Tutorial";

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

  // 다음에 할 일: 카드 → 덱 찾기
  const cta = !p
    ? null
    : cardsDone
      ? { href: href("/deck"), label: event ? "이 이벤트 덱 바로 찾기" : "덱 찾으러 가기" }
      : { href: href("/cards"), label: `먼저 내 카드 ${MIN_CARDS}장 넣기` };

  const subs: {
    no: number;
    path: string;
    title: string;
    desc: string;
    state: string | null;
    done: boolean;
    now: boolean;
  }[] = [
    {
      no: 1,
      path: "/cards",
      title: "보유 카드 체크",
      desc: "카드 목록 캡처로 한 번에 넣기",
      state:
        p === null
          ? null
          : p.cards === 0
            ? "아직 없음"
            : cardsDone
              ? `${p.cards}장`
              : `${p.cards}장 · ${MIN_CARDS - p.cards}장 더`,
      done: cardsDone,
      now: Boolean(p) && !cardsDone,
    },
    {
      no: 2,
      path: "/growth",
      title: "내실",
      desc: "건너뛰어도 돼요 · 대충 채우기 가능",
      state: p === null ? null : growthDone ? (p.rough ? "대충 입력" : "입력함") : "선택",
      done: growthDone,
      now: false,
    },
  ];

  return (
    <div className="home-menu">
      <section className="menu-card menu-deck" aria-labelledby="menu-deck" style={{ "--accent": "var(--cool)" } as CSSProperties}>
        <div className="menu-head">
          <span className="menu-icon" aria-hidden="true">
            <Icon name="deck" />
          </span>
          <div className="menu-head-text">
            <h2 id="menu-deck" className="menu-title">
              덱 편성
            </h2>
            <p className="menu-desc">내 카드와 내실로 이벤트 포인트가 가장 높은 덱이나, 목표 실스업을 채우는 헬퍼 덱을 찾아 줘요.</p>
          </div>
        </div>

        <div className="menu-event">
          <p className="menu-event-label">{event ? "지금 진행 중인 이벤트" : "이벤트 덱 찾기"}</p>
          <p className="menu-event-name">{event ? event.name : "이벤트를 골라 덱을 찾아요"}</p>
          {event?.bonus && <p className="menu-event-bonus">보너스 {event.bonus}</p>}
        </div>

        <ol className="menu-steps" aria-label="덱 편성 순서">
          {subs.map((x) => (
            <li key={x.path}>
              <Link href={href(x.path)} className={`menu-step${x.done ? " done" : ""}${x.now ? " now" : ""}`}>
                <span className="menu-step-no" aria-hidden="true">
                  {x.done ? "✓" : x.no}
                </span>
                <span className="menu-step-body">
                  <span className="menu-step-title">{x.title}</span>
                  <span className="menu-step-desc">{x.desc}</span>
                </span>
                {x.state && <span className="menu-step-state">{x.state}</span>}
              </Link>
            </li>
          ))}
          {/* 3단계: 두 기능 중 하나를 고름 */}
          <li className="menu-choose">
            <div className={`menu-choose-head${p && cardsDone && !deckDone ? " now" : ""}${deckDone ? " done" : ""}`}>
              <span className="menu-step-no" aria-hidden="true">
                {deckDone ? "✓" : 3}
              </span>
              <span className="menu-step-body">
                <span className="menu-step-title">덱 찾기</span>
                <span className="menu-step-desc">
                  {p !== null && !cardsDone ? "카드를 먼저 넣어 주세요 · " : ""}하고 싶은 것 하나를 골라요
                </span>
              </span>
            </div>
            <div className="menu-choices">
              <Link href={href("/deck")} className="menu-choice">
                <span className="menu-choice-title">덱 편성 도우미</span>
                <span className="menu-choice-desc">이벤트 포인트가 가장 높은 덱 (러너·이벤트 달리기)</span>
              </Link>
              <span className="menu-or" aria-hidden="true">
                또는
              </span>
              <Link href={href("/guide")} className="menu-choice">
                <span className="menu-choice-title">목표 덱 가이드라인</span>
                <span className="menu-choice-desc">실스업이 높은 헬퍼 덱 · 종합력이 높은 앵콜 덱</span>
              </Link>
            </div>
          </li>
        </ol>

        <div className="menu-actions">
          {cta ? (
            <Link href={cta.href} className="menu-cta">
              {cta.label} →
            </Link>
          ) : (
            <span className="menu-cta placeholder" aria-hidden="true" />
          )}
          <TutorialStartButton className="menu-tour" />
        </div>
      </section>

      <div className="menu-side">
      <section className="menu-card menu-shift" aria-labelledby="menu-shift" style={{ "--accent": "var(--happy)" } as CSSProperties}>
        <div className="menu-head">
          <span className="menu-icon" aria-hidden="true">
            <Icon name="shift" />
          </span>
          <div className="menu-head-text">
            <h2 id="menu-shift" className="menu-title">
              시프트 짜기
            </h2>
            <p className="menu-desc">러너와 헬퍼의 가능 시간·실스업을 넣으면 이벤트 시프트를 자동으로 짜 줘요.</p>
          </div>
        </div>
        <ul className="menu-points">
          <li>칸을 끌어서 가능 시간을 칠하기</li>
          <li>목표 시간과 앵콜까지 생각해서 자동 배치</li>
          <li>직접 고치고 🔒 고정 · 여러 시프트 저장</li>
          <li>&apos;글로 복사&apos;로 단톡방에 바로 공유</li>
        </ul>
        <div className="menu-actions">
          <Link href={href("/shift")} className="menu-cta">
            시프트 짜러 가기 →
          </Link>
        </div>
      </section>

      <section className="menu-card menu-ranking" aria-labelledby="menu-ranking" style={{ "--accent": "var(--cute)" } as CSSProperties}>
        <div className="menu-head">
          <span className="menu-icon" aria-hidden="true">
            <Icon name="ranking" />
          </span>
          <div className="menu-head-text">
            <h2 id="menu-ranking" className="menu-title">
              이벤트 랭킹판
            </h2>
            <p className="menu-desc">지금 이벤트의 1~100위와 보더 점수, 1시간 동안 늘어난 점수를 볼 수 있어요.</p>
          </div>
        </div>
        <div className="menu-actions">
          <Link href={href("/ranking")} className="menu-cta">
            랭킹 보러 가기 →
          </Link>
        </div>
      </section>

      <section className="menu-card menu-ranking" aria-labelledby="menu-fulldeck" style={{ "--accent": "var(--pure)" } as CSSProperties}>
        <div className="menu-head">
          <span className="menu-icon" aria-hidden="true">
            <Icon name="fulldeck" />
          </span>
          <div className="menu-head-text">
            <h2 id="menu-fulldeck" className="menu-title">
              완덱 표
            </h2>
            <p className="menu-desc">유닛·속성별로 실스업이 가장 높은 카드 5장과 캐릭터별 대체 카드를 볼 수 있어요.</p>
          </div>
        </div>
        <div className="menu-actions">
          <Link href={href("/fulldeck")} className="menu-cta">
            완덱 표 보러 가기 →
          </Link>
        </div>
      </section>
      </div>
    </div>
  );
}

/** 메뉴 아이콘 (선 아이콘) */
function Icon({ name }: { name: "deck" | "shift" | "ranking" | "fulldeck" }) {
  const paths: Record<typeof name, React.ReactNode> = {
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
    ranking: (
      <>
        <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" />
        <path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />
      </>
    ),
    fulldeck: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 10h18M9 10v10M15 10v10" />
        <path d="m12 5.6.6 1.3 1.4.2-1 1 .2 1.4-1.2-.7-1.2.7.2-1.4-1-1 1.4-.2Z" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
}
