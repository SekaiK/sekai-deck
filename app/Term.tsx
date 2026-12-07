"use client";
// 용어 옆 ⓘ: 누르면 짧은 설명이 보이고, 바깥을 누르거나 Esc·스크롤하면 닫힘.
// 표나 가로 스크롤 안에서도 잘리지 않게 화면 기준 위치(fixed)로 띄운다.
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { GLOSSARY, type GlossaryKey } from "@/lib/glossary";
import "./term.css";

const POP_WIDTH = 280;

/** 용어 이름 + ⓘ 설명. label을 주면 기본 이름 대신 그 글자를 보여 줌 */
export default function Term({ k, label }: { k: GlossaryKey; label?: string }) {
  const g = GLOSSARY[k];
  const alt = "alt" in g ? g.alt : undefined;
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const open = pos !== null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setPos(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPos(null);
    };
    const onScroll = () => setPos(null);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  return (
    <span className="term" ref={ref}>
      {label ?? g.label}
      {alt && <span className="term-alt">({alt})</span>}
      <button
        type="button"
        className="term-i"
        aria-label={`${g.label} 설명`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => {
          // 라벨·접는 메뉴 안에 있어도 그쪽은 동작하지 않게
          e.preventDefault();
          e.stopPropagation();
          if (open) {
            setPos(null);
            return;
          }
          const r = e.currentTarget.getBoundingClientRect();
          const width = Math.min(POP_WIDTH, window.innerWidth - 24);
          const left = Math.max(12, Math.min(r.left - 8, window.innerWidth - width - 12));
          // 화면 아래쪽이면 위로 띄움
          const below = window.innerHeight - r.bottom > 160;
          setPos(
            below
              ? { top: r.bottom + 6, left, width }
              : { top: r.top - 6, left, width, transform: "translateY(-100%)" },
          );
        }}
      >
        i
      </button>
      {open && (
        <span id={id} role="note" className="term-pop" style={pos}>
          <strong>
            {g.label}
            {alt && ` (${alt})`}
          </strong>
          {g.text}
        </span>
      )}
    </span>
  );
}
