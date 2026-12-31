import type { Metadata } from "next";
import { pageMeta, SITE_NAME } from "@/lib/seo";
import HomeView from "./HomeView";

// 한 번 만든 화면을 계속 재사용하고, 낮 12시·오후 3시·오후 8시(한국 시간)에만 새로 만듦 (lib/refreshSchedule.ts)
export const revalidate = false;

export const metadata: Metadata = pageMeta("/");

// 검색 결과 위쪽에 보일 사이트 이름 (구글 WebSite 구조화 데이터)
const WEBSITE_JSON = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: SITE_NAME,
  alternateName: ["Sekai Deck Maker", "프세카 덱 메이커"],
  url: "https://sekaik.github.io/",
});

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: WEBSITE_JSON }} />
      <HomeView region="kr" />
    </>
  );
}
