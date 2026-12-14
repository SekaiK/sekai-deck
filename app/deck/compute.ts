// 덱 계산 요청: 브라우저에서 계산하고(사이트에 계산용 데이터가 있을 때), 없으면 서버 API로 계산
import type { RecommendInput, RecommendResult } from "@/lib/recommendCore";
import { readApiJson } from "@/lib/readJson";

/** 서버 API로 계산할 때 응답을 기다리는 최대 시간 (네트워크 문제로 응답이 없을 때를 대비) */
const REQUEST_TIMEOUT_MS = 100_000;

export async function computeDecks(input: RecommendInput): Promise<RecommendResult> {
  const { recommendInBrowser, ClientDataMissing } = await import("@/lib/recommendClient");
  try {
    return await recommendInBrowser(input);
  } catch (e) {
    if (!(e instanceof ClientDataMissing)) throw e;
  }
  const res = await fetch("/api/recommend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    // 응답이 오지 않으면 무한히 기다리지 않도록
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await readApiJson<{ error?: string } & Record<string, unknown>>(res);
  if (!res.ok) throw new Error(data.error ?? "덱을 계산하지 못했습니다.");
  return data as unknown as RecommendResult;
}
