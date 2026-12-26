"use client";

// 완덱 표: 속성마다 스킬 합이 가장 높은 5장(최대치)과, 캐릭터별 대체 카드
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Attr } from "@/lib/master";
import type { FdCard, FdSlot, FullDeckData } from "@/lib/fullDeck";
import { loadStore } from "@/lib/presets";
import { regionHref } from "@/lib/region";

const ATTR_LABEL: Record<Attr, string> = {
  cute: "큐트",
  cool: "쿨",
  pure: "퓨어",
  happy: "해피",
  mysterious: "미스테리어스",
};
const TAB_KEY = "sekai-deck-kr:fulldeck-attr";
const UNIT_KEY = "sekai-deck-kr:fulldeck-unit";

const dateText = (t: number) => {
  const d = new Date(t + 9 * 3600 * 1000);
  return `${String(d.getUTCFullYear()).slice(2)}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCDate()).padStart(2, "0")}`;
};

export default function FullDeckTable({ data }: { data: FullDeckData }) {
  const jp = data.region === "jp";
  const [unitIdx, setUnitIdx] = useState(0);
  const [attr, setAttr] = useState<Attr>("cute");
  const [owned, setOwned] = useState<Set<number>>(new Set());
  const [presetName, setPresetName] = useState("");

  // 보유 카드: 지금 고른 프리셋 (브라우저에서만)
  useEffect(() => {
    const store = loadStore();
    const p = store.presets.find((x) => x.id === store.activeId) ?? store.presets[0];
    setOwned(new Set(Object.keys(p?.cards ?? {}).map(Number)));
    setPresetName(p?.name ?? "");
    try {
      const saved = localStorage.getItem(TAB_KEY) as Attr | null;
      if (saved && saved in ATTR_LABEL) setAttr(saved);
      const savedUnit = data.units.findIndex((u) => u.unit === localStorage.getItem(UNIT_KEY));
      if (savedUnit >= 0) setUnitIdx(savedUnit);
    } catch {
      // 저장소를 못 쓰면 큐트부터
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickUnit = (i: number) => {
    setUnitIdx(i);
    try {
      localStorage.setItem(UNIT_KEY, data.units[i].unit);
    } catch {
      // 무시
    }
  };

  const pickAttr = (a: Attr) => {
    setAttr(a);
    try {
      localStorage.setItem(TAB_KEY, a);
    } catch {
      // 무시
    }
  };

  const nameOf = useMemo(() => {
    const m = new Map(data.characters.map((c) => [c.id, c]));
    return (id: number) => m.get(id);
  }, [data.characters]);

  const unit = data.units[unitIdx];
  const table = unit?.attrs.find((a) => a.attr === attr);

  return (
    <main className="page fulldeck">
      <header className="masthead">
        <h1>완덱 표</h1>
        <p className="sub">
          유닛·속성마다 스킬(4레벨 기준)을 가장 높게 만들 수 있는 카드 5장과, 캐릭터별 대체 카드를 보여 줘요.
          {!jp && " 일본 서버에만 나온 카드도 한국 출시 예상일과 함께 넣었어요."}
        </p>
      </header>

      <div className="fd-owncta">
        <Link href={regionHref(data.region, "/cards")} className="button-link">
          내가 보유한 카드 체크하기
        </Link>
        <p>
          보유 카드 체크에서 가진 카드를 체크하면, 이 표에서 내가 가진 카드에 <span className="fd-own-mark">✓</span> 표시가 붙어요.
          {owned.size > 0 && ` 지금은 "${presetName}" 프리셋의 ${owned.size}장을 표시하고 있어요.`}
        </p>
      </div>

      {data.units.length > 1 && (
        <div className="fd-tabs" role="tablist" aria-label="유닛">
          {data.units.map((u, i) => (
            <button key={u.unit} type="button" role="tab" aria-selected={i === unitIdx} onClick={() => pickUnit(i)}>
              {u.name}
            </button>
          ))}
        </div>
      )}

      <div className="fd-tabs" role="tablist" aria-label="속성">
        {unit?.attrs.map((a) => (
          <button key={a.attr} type="button" role="tab" aria-selected={a.attr === attr} onClick={() => pickAttr(a.attr)}>
            <span className={`attr-dot attr-${a.attr}`} aria-hidden="true" />
            {ATTR_LABEL[a.attr]}
          </button>
        ))}
      </div>

      <ul className="fd-legend">
        <li>
          <span className="fd-k fd-normal">검정</span> 통상 카드
        </li>
        <li>
          <span className="fd-k fd-limited">빨강</span> 한정 카드
        </li>
        <li>
          <span className="fd-k fd-worldlink">보라</span> 월드링크 카드
        </li>
        {!jp && (
          <li>
            <span className="fd-k fd-gray">회색</span> 한국 서버에 아직 안 나온 카드 (아래 날짜는 출시 예상일)
          </li>
        )}
        {owned.size > 0 && (
          <li>
            <span className="fd-own-mark">✓</span> &quot;{presetName}&quot; 프리셋에서 가진 카드
          </li>
        )}
      </ul>

      {unit && table && (
        <>
          <section className={`fd-max attr-border-${attr}`} aria-label="최대치">
            <div className="fd-max-head">
              <strong>최대치 {table.max}%</strong>
              {!jp && table.maxNow !== table.max && <small>지금 한국 서버 카드로는 {table.maxNow}%</small>}
              <small>{unit.name} 카드 5장, 스킬 4레벨 합계</small>
            </div>
            <div className="fd-cards">
              {table.slots.map((s, i) => (
                <SlotTile key={i} slot={s} owned={owned} nameOf={(id) => nameOf(id)?.name ?? ""} jp={jp} />
              ))}
            </div>
          </section>

          <section className="fd-rows" aria-label="캐릭터별 대체 카드">
            {table.rows.map((row) => {
              const ch = row.characterId ? nameOf(row.characterId) : null;
              return (
                <div key={row.characterId} className="fd-row">
                  <div className="fd-who">
                    {ch ? (
                      <span className="fd-avatar" style={{ background: ch.color }}>
                        {ch.name}
                      </span>
                    ) : (
                      <span className="fd-avatar fd-vs">버추얼 싱어</span>
                    )}
                  </div>
                  <div className="fd-cards">
                    {row.cards.length === 0 && <p className="fd-none">카드 없음</p>}
                    {row.cards.map((c) => (
                      <CardTile key={c.id} card={c} owned={owned.has(c.id)} who={row.characterId ? undefined : nameOf(c.characterId)?.name} jp={jp} />
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
          <p className="fd-note">
            스킬 값은 {unit.name} 카드 5장으로만 짠 덱에서 스킬 4레벨일 때 최대값이에요. 조건 150은 같은 유닛 멤버 5명일 때,
            페스 140은 조건을 채웠을 때, 옵션 150/160은 블룸 페스 카드로 특훈 후 캐릭터 랭크를 최대로 올렸을 때 160이에요.
            {!jp && " 한국 출시 예상일은 일본 출시 1년 뒤로 계산해요."}
          </p>
        </>
      )}
    </main>
  );
}

function CardTile({ card, owned, who, jp }: { card: FdCard; owned: boolean; who?: string; jp: boolean }) {
  const gray = !card.released;
  return (
    <figure className={`fd-card${gray ? " fd-grayed" : ""}${owned ? " fd-owned" : ""}`} title={card.title}>
      <div className="fd-thumbs">
        <img src={card.thumbNormal} alt="" loading="lazy" width={64} height={64} />
        <img src={card.thumbTrained} alt="" loading="lazy" width={64} height={64} />
        {owned && <span className="fd-own-mark" aria-label="가진 카드">✓</span>}
      </div>
      <figcaption>
        <span className={`fd-label fd-${card.kind}`}>{card.label}</span>
        {who && <span className="fd-who-small">{who}</span>}
        {gray && <span className="fd-date">{jp ? "출시 " : ""}{dateText(card.releaseAt)}</span>}
      </figcaption>
    </figure>
  );
}

function SlotTile({ slot, owned, nameOf, jp }: { slot: FdSlot; owned: Set<number>; nameOf: (id: number) => string; jp: boolean }) {
  if (slot.card) return <CardTile card={slot.card} owned={owned.has(slot.card.id)} who={nameOf(slot.card.characterId)} jp={jp} />;
  return (
    <figure className="fd-card fd-choice">
      <div className="fd-choice-box">{slot.choices.map(nameOf).join(", ")} 택1</div>
      <figcaption>
        <span className="fd-label fd-normal">{slot.label}</span>
      </figcaption>
    </figure>
  );
}
