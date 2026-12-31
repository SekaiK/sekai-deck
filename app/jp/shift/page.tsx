import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import ShiftPlanner from "../../shift/ShiftPlanner";
import { shiftEvents } from "../../shift/shiftEvents";

export const metadata: Metadata = pageMeta("/shift", true);

// 한 번 만든 화면을 계속 재사용하고, 낮 12시·오후 3시·오후 8시(한국 시간)에만 새로 만듦 (lib/refreshSchedule.ts)
export const revalidate = false;

export default async function JpShiftPage() {
  return <ShiftPlanner events={await shiftEvents("jp")} />;
}
