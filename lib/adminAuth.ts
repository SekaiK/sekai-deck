// 관리자 비밀번호 확인 (서버 환경 변수 ADMIN_TOKEN). 여러 번 틀리면 그 접속을 10분 동안 막음.
import "server-only";
import { createHash, timingSafeEqual } from "crypto";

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

export const NO_STORE = { "Cache-Control": "no-store" };

/** 요청 본문을 읽고 비밀번호를 확인. 맞으면 본문, 아니면 돌려줄 오류 응답 */
export async function checkAdmin<T extends Record<string, unknown>>(req: Request): Promise<{ body: T } | { error: Response }> {
  const json = (error: string, status: number) => ({ error: Response.json({ error }, { status, headers: NO_STORE }) });
  const secret = process.env.ADMIN_TOKEN ?? "";
  if (secret.length < 8) return json("관리자 기능이 꺼져 있어요.", 404);

  const ip = clientIp(req);
  const now = Date.now();
  const f = fails().get(ip);
  if (f && f.n >= FAIL_LIMIT && f.until > now) return json("비밀번호를 여러 번 틀려서 잠시 막혔어요. 10분 뒤에 다시 해 주세요.", 429);

  let body = {} as T;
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
    return json("비밀번호가 맞지 않아요.", 401);
  }
  fails().delete(ip);
  return { body };
}
