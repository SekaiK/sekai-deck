import type { Metadata } from "next";
import { IBM_Plex_Sans_KR } from "next/font/google";
import ApiBridge from "./ApiBridge";
import OnlineCount from "./OnlineCount";
import SiteFooter from "./SiteFooter";
import SiteNav from "./SiteNav";
import Tutorial from "./Tutorial";
import UpdateNotice from "./UpdateNotice";
import { THEME_SCRIPT } from "@/lib/theme";
import { PAGES, SITE_NAME, SITE_URL } from "@/lib/seo";
import "./globals.css";

const plex = IBM_Plex_Sans_KR({
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  display: "swap",
});

// GitHub Pages(정적 빌드)만 검색에 올리고, API 서버 주소로 보이는 같은 화면은 검색에서 뺌
const isStaticBuild = process.env.BUILD_TARGET === "static";

export const metadata: Metadata = {
  metadataBase: new URL(`${SITE_URL}/`),
  title: { default: PAGES["/"].title, template: `%s | ${SITE_NAME}` },
  description: PAGES["/"].description,
  applicationName: SITE_NAME,
  keywords: ["프세카", "프로세카", "프로젝트 세카이", "덱 편성", "덱 추천", "덱 시뮬레이터", "이벤트 덱", "헬퍼덱", "앵콜덱", "랭킹판", "이벤런 계산기"],
  // 구글 서치 콘솔 소유 확인
  verification: { google: "KYEPMI-Ia7KchxmTO8RRcfiQ2JYOT7D6uscRGZpc8h8" },
  robots: isStaticBuild ? { index: true, follow: true } : { index: false, follow: false },
  openGraph: { siteName: SITE_NAME, locale: "ko_KR", type: "website" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // 테마는 화면이 그려지기 전에 붙여서 깜빡임이 없게 함 (그래서 서버 결과와 달라도 경고하지 않음)
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className={plex.className}>
        <ApiBridge />
        <SiteNav />
        {children}
        <SiteFooter />
        <Tutorial />
        <UpdateNotice />
        <OnlineCount />
      </body>
    </html>
  );
}
