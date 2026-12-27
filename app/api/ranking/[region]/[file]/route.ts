import { isRankingFile, isRankingRegion, rankingFile } from "@/lib/ranking";
import { withStats } from "@/lib/adminStats";

export const dynamic = "force-dynamic";

/**
 * 이벤트 랭킹판 데이터: /api/ranking/{kr|jp}/live.json (지금 순위), player-등수.json (유저별 판수·시간대별 점수), border-등수.json (보더).
 * 새 기록마다 만들어 둔 파일을 그대로 보냄. 브라우저가 이미 같은 버전을 갖고 있으면 304만 보냄.
 * Nginx가 랭킹 폴더(.ranking)를 직접 내보내도록 설정하면 이 경로는 쓰이지 않음.
 */
async function handleGET(req: Request, { params }: { params: Promise<{ region: string; file: string }> }) {
  const { region, file } = await params;
  if (!isRankingRegion(region) || !isRankingFile(file)) return new Response("Not found", { status: 404 });
  const f = await rankingFile(region, file);
  if (!f) return Response.json({ error: "아직 랭킹을 받아 오지 못했어요. 잠시 후 다시 확인해 주세요." }, { status: 503 });
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=30",
    ETag: f.etag,
    Vary: "Accept-Encoding",
  };
  if (req.headers.get("if-none-match") === f.etag) return new Response(null, { status: 304, headers });
  if (/\bgzip\b/.test(req.headers.get("accept-encoding") ?? "")) {
    return new Response(new Uint8Array(f.gz), { headers: { ...headers, "Content-Encoding": "gzip" } });
  }
  return new Response(new Uint8Array(f.body), { headers });
}

export const GET = withStats("ranking", handleGET);
