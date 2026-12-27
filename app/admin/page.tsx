import type { Metadata } from "next";
import AdminPanel from "./AdminPanel";
import "./admin.css";

// 관리자 화면: 메뉴·사이트맵에 없고 검색에도 안 나옴. 화면 자체는 비밀번호 칸만 있고,
// 서버 상태는 비밀번호(서버의 ADMIN_TOKEN)가 맞을 때만 서버가 돌려줌.
export const metadata: Metadata = {
  title: "관리자",
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminPage() {
  return <AdminPanel />;
}
