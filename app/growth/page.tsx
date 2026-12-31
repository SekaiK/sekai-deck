import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getGrowthMaster } from "@/lib/growth";
import { getMasterSnapshot } from "@/lib/master";
import GrowthEditor from "./GrowthEditor";
import "./growth.css";

export const metadata: Metadata = pageMeta("/growth");

// 한 번 만든 화면을 계속 재사용하고, 낮 12시·오후 3시·오후 8시(한국 시간)에만 새로 만듦 (lib/refreshSchedule.ts)
export const revalidate = false;

export default async function GrowthPage() {
  const { characters, units, event } = await getMasterSnapshot();
  const master = await getGrowthMaster(event?.id);
  return <GrowthEditor characters={characters} units={units} master={master} />;
}
