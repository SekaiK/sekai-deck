import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { externalChecks, serverStatus } from "@/lib/adminStatus";

// 관리자 상태 확인. 서버 환경 변수 ADMIN_TOKEN과 같은 비밀번호를 보낸 경우에만 상태를 돌려줌.
// ADMIN_TOKEN이 없으면 이 기능은 꺼져 있음(404). 비밀번호를 여러 번 틀리면 10분 동안 막음.
export const dynamic = "force-dynamic";

const FAIL_LIMIT = 8;
const FAIL_WINDOW_MS = 10 * 60 * 1000;

declare global {
  // eslint-disable-next-line no-var
  var __sekaiAdminFails: Map<string, { n: number; until: number }> | undefined;
}

function fails() {
  globalThis.__sekaiAdminFails ??= new Map();
  return globalThis.__sekaiAdminFails;
}

function clientIp(req: Request) {
  return (req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local").trim();
}

function sameSecret(a: string, b: string) {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

const noStore = { "Cache-Control": "no-store" };

/** GitHub Pages 화면에서 오는 요청의 사전 확인(CORS) */
export function OPTIONS() {
  return new Response(null, { status: 204 });
}

export async function POST(req: Request) {
  const secret = process.env.ADMIN_TOKEN ?? "";
  if (secret.length < 8) return NextResponse.json({ error: "관리자 기능이 꺼져 있어요." }, { status: 404, headers: noStore });

  const ip = clientIp(req);
  const now = Date.now();
  const f = fails().get(ip);
  if (f && f.n >= FAIL_LIMIT && f.until > now) {
    return NextResponse.json({ error: "비밀번호를 여러 번 틀려서 잠시 막혔어요. 10분 뒤에 다시 해 주세요." }, { status: 429, headers: noStore });
  }

  let body: { token?: unknown; check?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    // 아래에서 비밀번호 틀림으로 처리
  }
  const token = typeof body.token === "string" ? body.token : "";
  if (!token || !sameSecret(token, secret)) {
    const cur = f && f.until > now ? f : { n: 0, until: now + FAIL_WINDOW_MS };
    cur.n++;
    fails().set(ip, cur);
    return NextResponse.json({ error: "비밀번호가 맞지 않아요." }, { status: 401, headers: noStore });
  }
  fails().delete(ip);

  const [status, checks] = await Promise.all([serverStatus(), body.check === true ? externalChecks() : Promise.resolve(null)]);
  return NextResponse.json({ ...status, checks }, { headers: noStore });
}
