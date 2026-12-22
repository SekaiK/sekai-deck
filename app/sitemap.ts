import type { MetadataRoute } from "next";
import { allPages } from "@/lib/seo";

// 검색 엔진에 알려 줄 페이지 목록 (/sitemap.xml). 구글 서치 콘솔에 이 주소를 제출함
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return allPages().map((url) => ({
    url,
    lastModified: now,
    changeFrequency: url.includes("/ranking") ? "hourly" : "daily",
    priority: url.endsWith("/sekai-deck/") || url.endsWith("/deck") ? 1 : 0.7,
  }));
}
