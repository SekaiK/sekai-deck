// 지금 올라가 있는 빌드 이름과 버전. 열려 있는 화면이 이 값과 자기 빌드 이름을 비교해서
// 새 버전이 올라왔으면 새로고침 알림을 띄움 (app/UpdateNotice.tsx)
import { PATCH_NOTES } from "@/lib/patchNotes";

export const dynamic = "force-static";

export function GET() {
  return Response.json({
    id: process.env.NEXT_PUBLIC_BUILD_ID ?? "",
    version: PATCH_NOTES[0]?.version ?? "",
  });
}
