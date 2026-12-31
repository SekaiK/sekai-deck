import { revalidatePath, revalidateTag } from "next/cache";
import { clearMasterCache } from "@/lib/recommend";
import { refreshSecret } from "@/lib/refreshSchedule";

export const dynamic = "force-dynamic";

/** 낮 12시·오후 3시·오후 8시 예약과 관리자 수동 갱신(lib/refreshSchedule.ts)이 부르는 화면 갱신. 같은 서버 안에서만 부를 수 있음 */
export async function POST(req: Request) {
  if (req.headers.get("x-refresh-secret") !== refreshSecret()) {
    return new Response("Forbidden", { status: 403 });
  }
  clearMasterCache();
  // 바로 만료시켜 다음 요청에서 새 데이터를 받게 함
  revalidateTag("master", { expire: 0 });
  // 모든 화면(덱 편성 도우미, 목표 덱, 완덱 표, 랭킹판 등 한국·일본 모두)
  revalidatePath("/", "layout");
  return Response.json({ ok: true, at: Date.now() });
}
