import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getMasterSnapshot } from "@/lib/master";
import { getSongOptions } from "@/lib/songs";
import RankingBoard from "../../ranking/RankingBoard";
import "../../deck/deck.css";
import "../../deck/fixedCards.css";

export const metadata: Metadata = pageMeta("/ranking", true);

// 화면 틀(이벤런 계산기용 카드·곡 정보 포함)은 낮 12시·오후 3시·오후 8시에만 새로 만들고,
// 순위는 브라우저가 서버(/api/ranking/jp/live.json)에서 받아 옴
export const revalidate = false;

export default async function JpRankingPage() {
  const [snapshot, songs] = await Promise.all([getMasterSnapshot("jp"), getSongOptions("jp")]);
  return <RankingBoard region="jp" snapshot={snapshot} songs={songs.all} />;
}
