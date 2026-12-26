import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getFullDeck } from "@/lib/fullDeck";
import FullDeckTable from "../../fulldeck/FullDeckTable";
import "../../fulldeck/fulldeck.css";

export const metadata: Metadata = pageMeta("/fulldeck", true);

export const revalidate = false;

export default async function JpFullDeckPage() {
  return <FullDeckTable data={await getFullDeck("jp")} />;
}
