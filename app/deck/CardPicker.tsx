"use client";

import { useState } from "react";
import type { CardView } from "@/lib/master";

/** 보유 카드 중에서 카드를 고르는 목록 (고정할 카드, 직접 만드는 덱) */
export default function CardPicker({
  cards,
  characters,
  selected,
  full,
  onToggle,
  mode = "fix",
}: {
  cards: CardView[];
  characters: { id: number; name: string }[];
  selected: number[];
  full: boolean;
  onToggle: (id: number) => void;
  /** fix: 고정할 카드 고르기, build: 덱 직접 만들기 */
  mode?: "fix" | "build";
}) {
  const fixed = selected;
  const verb = mode === "fix" ? "고정한" : "고른";
  const [query, setQuery] = useState("");
  const [charId, setCharId] = useState<number | "all">("all");
  const charName = new Map(characters.map((c) => [c.id, c.name]));
  const q = query.trim();
  const list = cards.filter(
    (c) =>
      (charId === "all" || c.characterId === charId) &&
      (q === "" || c.title.includes(q) || (charName.get(c.characterId) ?? "").includes(q)),
  );
  const LIMIT = 60;
  return (
    <div className="picker">
      <div className="picker-filters">
        <label className="field">
          <span>캐릭터</span>
          <select value={charId} onChange={(e) => setCharId(e.target.value === "all" ? "all" : Number(e.target.value))}>
            <option value="all">전체</option>
            {characters
              .filter((ch) => cards.some((c) => c.characterId === ch.id))
              .map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
          </select>
        </label>
        <label className="field grow">
          <span>카드·캐릭터 이름</span>
          <input type="search" value={query} placeholder="예: 미쿠, Happy Birthday" onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <p className="hint">
        이 이벤트에서 쓸 수 있는 보유 카드 {list.length}장{list.length > LIMIT && ` 중 ${LIMIT}장만 보여요. 캐릭터나 이름으로 좁혀 보세요`}.
        {full && ` 이미 5장을 ${mode === "fix" ? "고정해서" : "골라서"}, 더 넣으려면 하나를 빼야 해요.`} 같은 캐릭터 카드를 고르면 원래 {verb}{" "}
        카드와 바뀌어요.
      </p>
      <ul className="picker-grid">
        {list.slice(0, LIMIT).map((c) => {
          const on = fixed.includes(c.id);
          return (
            <li key={c.id}>
              <button
                type="button"
                className={`picker-card attr-border-${c.attr}`}
                aria-pressed={on}
                disabled={!on && full && !fixed.some((id) => cards.find((x) => x.id === id)?.characterId === c.characterId)}
                onClick={() => onToggle(c.id)}
                title={`${charName.get(c.characterId)} ${c.title}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.thumbTrained ?? c.thumbNormal} alt="" width={64} height={64} loading="lazy" />
                <span className="picker-name">{charName.get(c.characterId)}</span>
                <span className="picker-title">{c.title}</span>
                {on && (
                  <span className="pin" aria-hidden="true">
                    {mode === "fix" ? "📌" : "✓"}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
