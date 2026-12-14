"use client";

// 메인 화면 오른쪽 아래 "현재 접속자 N명". 사이트 어느 화면에서든 30초마다 서버에 접속 중이라고 알리고,
// 숫자는 메인 화면에서만 보여 줌. 서버가 응답하지 않으면 숫자를 숨김.
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import "./onlineCount.css";

const BEAT_MS = 30_000;

/** 이 브라우저의 이름 (탭을 여러 개 열어도 한 명으로 셈) */
function clientId(): string {
  const make = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  try {
    let id = localStorage.getItem("sekai-online-id");
    if (!id) {
      id = make();
      localStorage.setItem("sekai-online-id", id);
    }
    return id;
  } catch {
    return make();
  }
}

export default function OnlineCount() {
  const pathname = usePathname() ?? "/";
  const home = pathname === "/" || pathname === "/jp" || pathname === "/jp/";
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    const id = clientId();
    let stop = false;
    const beat = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/online", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { count?: number };
        if (!stop) setCount(typeof data.count === "number" ? Math.max(1, data.count) : null);
      } catch {
        if (!stop) setCount(null);
      }
    };
    beat();
    const timer = window.setInterval(beat, BEAT_MS);
    const onShow = () => document.visibilityState === "visible" && beat();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  if (!home || count === null) return null;
  return (
    <div className="online-count" role="status" aria-live="off">
      <span className="online-dot" aria-hidden="true" />
      현재 접속자 <strong>{count.toLocaleString("ko-KR")}</strong>명
    </div>
  );
}
