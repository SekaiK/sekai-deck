import { NextResponse } from "next/server";

// 현재 접속자 수: 사이트를 열어 둔 브라우저가 30초마다 알려 오고, 최근 70초 안에 알려 온 브라우저 수를 셈.
// 서버 메모리에만 두므로 서버를 다시 켜면 0부터 다시 셈 (1분 안에 원래대로 돌아옴).
export const dynamic = "force-dynamic";

const ALIVE_MS = 70_000;
const MAX_CLIENTS = 20_000;
const seen = new Map<string, number>();

function count(now: number) {
  for (const [id, t] of seen) if (now - t > ALIVE_MS) seen.delete(id);
  return seen.size;
}

/** GitHub Pages 화면에서 오는 요청의 사전 확인(CORS) */
export function OPTIONS() {
  return new Response(null, { status: 204 });
}

export async function POST(req: Request) {
  const now = Date.now();
  let id = "";
  try {
    const body = await req.json();
    id = typeof body?.id === "string" ? body.id : "";
  } catch {
    // 잘못된 요청은 숫자만 돌려줌
  }
  if (/^[A-Za-z0-9-]{8,64}$/.test(id) && (seen.has(id) || seen.size < MAX_CLIENTS)) seen.set(id, now);
  return NextResponse.json({ count: count(now) }, { headers: { "Cache-Control": "no-store" } });
}

export function GET() {
  return NextResponse.json({ count: count(Date.now()) }, { headers: { "Cache-Control": "no-store" } });
}
