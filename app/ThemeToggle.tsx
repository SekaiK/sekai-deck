"use client";

// 위쪽 메뉴의 테마 버튼: 누를 때마다 화이트 ↔ 다크
import { useEffect, useState } from "react";
import { applyTheme, readTheme, type ThemeChoice } from "@/lib/theme";

const LABEL: Record<ThemeChoice, string> = { light: "화이트", dark: "다크" };

export default function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice | null>(null);
  useEffect(() => setChoice(readTheme()), []);

  const cur = choice ?? "light";
  const next: ThemeChoice = cur === "light" ? "dark" : "light";
  const change = () => {
    applyTheme(next);
    setChoice(next);
  };

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={change}
      title={`${LABEL[next]} 모드로 바꾸기`}
      aria-label={`화면 테마 바꾸기 (지금: ${LABEL[cur]} 모드)`}
      // 처음 그릴 때는 저장된 테마를 아직 모르므로 읽은 뒤에 보여 줌
      style={choice === null ? { visibility: "hidden" } : undefined}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {cur === "light" ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        ) : (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        )}
      </svg>
      <span className="theme-label">{LABEL[cur]}</span>
    </button>
  );
}
