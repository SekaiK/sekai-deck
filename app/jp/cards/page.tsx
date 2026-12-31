import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getMasterSnapshot } from "@/lib/master";
import CardBrowser from "../../CardBrowser";
import "../../cards/cards.css";

export const metadata: Metadata = pageMeta("/cards", true);

// 한 번 만든 화면을 계속 재사용하고, 낮 12시·오후 3시·오후 8시(한국 시간)에만 새로 만듦 (lib/refreshSchedule.ts)
export const revalidate = false;

export default async function JpCardsPage() {
  const snapshot = await getMasterSnapshot("jp");
  return <CardBrowser snapshot={snapshot} />;
}
