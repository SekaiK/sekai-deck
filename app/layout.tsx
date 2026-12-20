import type { Metadata } from "next";
import { IBM_Plex_Sans_KR } from "next/font/google";
import ApiBridge from "./ApiBridge";
import OnlineCount from "./OnlineCount";
import SiteNav from "./SiteNav";
import Tutorial from "./Tutorial";
import UpdateNotice from "./UpdateNotice";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const plex = IBM_Plex_Sans_KR({
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "세카이 덱 메이커",
  description: "프로젝트 세카이 한국 서버·일본 서버 보유 카드로 이벤트 덱 짜기",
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
        <Tutorial />
        <UpdateNotice />
        <OnlineCount />
      </body>
    </html>
  );
}
