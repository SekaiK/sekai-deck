// 검색 노출용 정보: 사이트 주소, 페이지별 제목·설명, 대표 주소(canonical), 공유 미리보기(OG)
import type { Metadata } from "next";

/** 검색에 올릴 대표 주소 (GitHub Pages). 다른 주소로 옮기면 NEXT_PUBLIC_SITE_URL로 바꿈 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://sekaik.github.io/sekai-deck").replace(/\/+$/, "");
export const SITE_NAME = "세카이 덱 메이커";

/** 페이지 주소 → 전체 주소 ("/" → https://.../sekai-deck/) */
export const pageUrl = (path: string) => (path === "/" ? `${SITE_URL}/` : `${SITE_URL}${path}`);

/** 페이지별 제목·설명 (한국 서버 / 일본 서버) */
export const PAGES = {
  "/": {
    title: "세카이 덱 메이커 - 프세카 덱 편성·이벤트 덱 추천 시뮬레이터",
    description:
      "프로젝트 세카이(프세카) 보유 카드와 내실로 이벤트 최적 덱을 편성하는 덱 시뮬레이터예요. 덱 편성 도우미, 헬퍼덱·앵콜덱 가이드라인, 시프트 짜기, 실시간 이벤트 랭킹판과 이벤런 계산기를 무료로 쓸 수 있어요.",
  },
  "/cards": {
    title: "보유 카드 체크하기 - 프세카 카드 목록·스크린샷 불러오기",
    description:
      "프로젝트 세카이 보유 카드를 체크하고 특훈·마스터 랭크·스킬 레벨을 넣어요. 게임 카드 목록 스크린샷으로 한 번에 불러올 수도 있어요. 넣은 카드는 덱 편성에 그대로 쓰여요.",
  },
  "/growth": {
    title: "내실 입력 - 에어리어 아이템·캐릭터 랭크",
    description:
      "프세카 에어리어 아이템, 캐릭터 랭크, 마이세카이 게이트, 칭호 같은 내실을 넣으면 덱 종합력 계산에 반영돼요. 에어리어 아이템은 스크린샷으로 불러올 수 있어요.",
  },
  "/deck": {
    title: "덱 편성 도우미 - 프세카 이벤트 덱 추천·덱 시뮬레이터",
    description:
      "보유 카드와 내실로 프로젝트 세카이 이벤트 포인트·종합력·스킬이 가장 높은 덱을 찾아 주는 덱 편성 시뮬레이터예요. 솔로·멀티·치어풀 라이브와 곡별 계산, 덱 저장과 비교를 지원해요.",
  },
  "/guide": {
    title: "목표 덱 가이드라인 - 프세카 헬퍼덱·앵콜덱 실스업 계산",
    description:
      "프세카 헬퍼덱(실효 스킬)과 앵콜덱을 계산하고, 목표 실스업까지 스킬 레벨·특훈·캐릭터 랭크·새 카드로 얼마나 올릴 수 있는지 알려 줘요.",
  },
  "/fulldeck": {
    title: "완덱 표 - 프세카 속성별 실스업 최대 덱·대체 카드",
    description:
      "프로젝트 세카이 유닛·속성별로 스킬(실스업)이 가장 높은 완덱 5장과 캐릭터별 대체 카드를 보여 줘요. 일본 서버 신규 카드와 한국 출시 예상일도 자동으로 반영돼요.",
  },
  "/shift": {
    title: "시프트 짜기 - 프세카 이벤트 러너·헬퍼 시프트표",
    description:
      "프로젝트 세카이 이벤트 달리기에서 러너가 진행하는 시간마다 어떤 헬퍼를 넣으면 좋을지 자동으로 시프트표를 짜 줘요.",
  },
  "/ranking": {
    title: "이벤트 랭킹판 - 프세카 실시간 랭킹·보더·이벤런 계산기",
    description:
      "프로젝트 세카이 이벤트 1~100위와 보더 점수를 3분마다 확인해 보여 줘요. 유저별 시속·점수 그래프·시간대별 점수와, 목표 등수까지 몇 판이 필요한지 알려 주는 이벤런 계산기가 있어요.",
  },
} as const;
export type PagePath = keyof typeof PAGES;

/** 페이지 메타데이터 만들기. jp면 일본 서버 페이지 (/jp/...) */
export function pageMeta(path: PagePath, jp = false): Metadata {
  const base = PAGES[path];
  const url = pageUrl(jp ? (path === "/" ? "/jp" : `/jp${path}`) : path);
  const title = jp ? base.title.replace(/^([^-]+?) - /, "$1 (일본 서버) - ").replace("프세카", "프세카 일섭") : base.title;
  const description = jp ? `[일본 서버] ${base.description}` : base.description;
  return {
    // 메인은 사이트 이름이 앞에 있어서 그대로, 나머지는 "제목 | 세카이 덱 메이커"
    title: path === "/" ? { absolute: title } : title,
    description,
    alternates: { canonical: url },
    openGraph: { title: path === "/" ? title : `${title} | ${SITE_NAME}`, description, url, siteName: SITE_NAME, locale: "ko_KR", type: "website" },
    twitter: { card: "summary", title: path === "/" ? title : `${title} | ${SITE_NAME}`, description },
  };
}

/** 사이트맵에 넣을 모든 페이지 주소 */
export function allPages() {
  const paths = Object.keys(PAGES) as PagePath[];
  return [...paths.map((p) => pageUrl(p)), ...paths.map((p) => pageUrl(p === "/" ? "/jp" : `/jp${p}`))];
}
