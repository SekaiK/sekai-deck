import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getFullDeck } from "@/lib/fullDeck";
import FullDeckTable from "./FullDeckTable";
import "./fulldeck.css";

export const metadata: Metadata = pageMeta("/fulldeck");

// 낮 12시·오후 3시·오후 8시(한국 시간) 데이터 갱신 때만 새로 만듦 → 일본 신규 카드도 그때 자동으로 들어감
export const revalidate = false;

export default async function FullDeckPage() {
  return <FullDeckTable data={await getFullDeck("kr")} />;
}
