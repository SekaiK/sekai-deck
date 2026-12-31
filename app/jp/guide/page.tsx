import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getEventOptions } from "@/lib/events";
import { getMasterSnapshot } from "@/lib/master";
import GuideHelper from "../../guide/GuideHelper";
import "../../deck/deck.css";
import "../../guide/guide.css";

export const metadata: Metadata = pageMeta("/guide", true);

// 한 번 만든 화면을 계속 재사용하고, 낮 12시·오후 3시·오후 8시(한국 시간)에만 새로 만듦 (lib/refreshSchedule.ts)
export const revalidate = false;

export default async function JpGuidePage() {
  const [snapshot, events] = await Promise.all([getMasterSnapshot("jp"), getEventOptions("jp")]);
  return <GuideHelper snapshot={snapshot} events={events} />;
}
