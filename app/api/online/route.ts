import { NextResponse } from "next/server";
import { markOnline, onlineCount } from "@/lib/online";
import { withStats } from "@/lib/adminStats";

// 현재 접속자 수 (lib/online.ts)
export const dynamic = "force-dynamic";

/** GitHub Pages 화면에서 오는 요청의 사전 확인(CORS) */
export function OPTIONS() {
  return new Response(null, { status: 204 });
}

export const POST = withStats("online", async (req: Request) => {
  const now = Date.now();
  let id = "";
  try {
    const body = await req.json();
    id = typeof body?.id === "string" ? body.id : "";
  } catch {
    // 잘못된 요청은 숫자만 돌려줌
  }
  markOnline(id, now);
  return NextResponse.json({ count: onlineCount(now) }, { headers: { "Cache-Control": "no-store" } });
});

export function GET() {
  return NextResponse.json({ count: onlineCount() }, { headers: { "Cache-Control": "no-store" } });
}
