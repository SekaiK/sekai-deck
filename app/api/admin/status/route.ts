import { NextResponse } from "next/server";
import { checkAdmin, NO_STORE } from "@/lib/adminAuth";
import { externalChecks, serverStatus } from "@/lib/adminStatus";

// 관리자 상태 확인. 서버 환경 변수 ADMIN_TOKEN과 같은 비밀번호를 보낸 경우에만 상태를 돌려줌 (lib/adminAuth.ts)
export const dynamic = "force-dynamic";

/** GitHub Pages 화면에서 오는 요청의 사전 확인(CORS) */
export function OPTIONS() {
  return new Response(null, { status: 204 });
}

export async function POST(req: Request) {
  const auth = await checkAdmin<{ token?: string; check?: boolean }>(req);
  if ("error" in auth) return auth.error;
  const [status, checks] = await Promise.all([serverStatus(), auth.body.check === true ? externalChecks() : Promise.resolve(null)]);
  return NextResponse.json({ ...status, checks }, { headers: NO_STORE });
}
