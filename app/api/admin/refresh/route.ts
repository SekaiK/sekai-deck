import { NextResponse } from "next/server";
import { checkAdmin, NO_STORE } from "@/lib/adminAuth";
import { recordJob } from "@/lib/adminStats";
import { dispatchPagesBuild } from "@/lib/githubPages";
import { runServerRefresh } from "@/lib/refreshSchedule";

// 관리자 수동 갱신: 이벤트·카드 데이터를 지금 새로 받음
// - server: 계산 서버의 게임 데이터·화면을 새로 만듦 (바로 끝남)
// - site: 사이트(GitHub Pages)를 다시 빌드해서 덱 편성 도우미의 이벤트 목록 등을 새로 반영 (3~5분)
export const dynamic = "force-dynamic";

const COOLDOWN_MS = 60 * 1000;

declare global {
  // eslint-disable-next-line no-var
  var __sekaiManualRefreshAt: number | undefined;
}

/** GitHub Pages 화면에서 오는 요청의 사전 확인(CORS) */
export function OPTIONS() {
  return new Response(null, { status: 204 });
}

export async function POST(req: Request) {
  const auth = await checkAdmin<{ token?: string; target?: string }>(req);
  if ("error" in auth) return auth.error;
  const target = auth.body.target === "server" || auth.body.target === "site" ? auth.body.target : "both";

  const now = Date.now();
  const last = globalThis.__sekaiManualRefreshAt ?? 0;
  if (now - last < COOLDOWN_MS) {
    return NextResponse.json(
      { error: `방금 갱신했어요. ${Math.ceil((COOLDOWN_MS - (now - last)) / 1000)}초 뒤에 다시 눌러 주세요.` },
      { status: 429, headers: NO_STORE },
    );
  }
  globalThis.__sekaiManualRefreshAt = now;

  const [server, site] = await Promise.all([
    target === "site" ? Promise.resolve(null) : runServerRefresh("수동"),
    target === "server" ? Promise.resolve(null) : dispatchPagesBuild(),
  ]);
  if (site) recordJob("pages-dispatch", site.ok, site.message);
  return NextResponse.json({ server, site }, { headers: NO_STORE });
}
