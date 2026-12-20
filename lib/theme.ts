// 화면 테마 (화이트 · 다크). 고른 값은 브라우저에 저장하고, <html data-theme="...">로 붙인다.
// 아직 고른 적이 없으면 처음에는 기기 설정(prefers-color-scheme)을 따른다.
export type ThemeChoice = "light" | "dark";
export const THEME_KEY = "sekai-theme";

/** 화면이 그려지기 전에 실행: 저장된 테마를 바로 붙여 깜빡임을 막음 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

/** 지금 화면에 적용된 테마 (고른 값, 없으면 기기 설정) */
export function readTheme(): ThemeChoice {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === "light" || t === "dark") return t;
  } catch {
    // 저장소를 못 쓰면 기기 설정
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(choice: ThemeChoice) {
  document.documentElement.dataset.theme = choice;
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {
    // 저장 못 해도 이번 화면에는 적용
  }
}
