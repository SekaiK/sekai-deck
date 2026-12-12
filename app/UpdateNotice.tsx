"use client";
// 새 버전 알림: 열어 둔 화면보다 새 버전이 올라가 있으면 새로고침하라고 알려 줌
//  - 이 화면의 빌드 이름(NEXT_PUBLIC_BUILD_ID)과 서버의 /version.json을 비교
//  - 화면을 다시 볼 때(탭 전환·창 포커스)와 5분마다 확인
import { useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/region";
import "./updateNotice.css";

const MY_BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "";
const CHECK_EVERY_MS = 5 * 60 * 1000;
const MIN_GAP_MS = 30 * 1000;

export default function UpdateNotice() {
  const [next, setNext] = useState<{ id: string; version: string } | null>(null);
  const [hiddenId, setHiddenId] = useState<string | null>(null);

  useEffect(() => {
    // 개발 중(npm run dev)이거나 빌드 이름을 모르면 확인하지 않음
    if (!MY_BUILD || process.env.NODE_ENV !== "production") return;
    let last = 0;
    let stopped = false;
    const check = async () => {
      const now = Date.now();
      if (now - last < MIN_GAP_MS || document.visibilityState === "hidden") return;
      last = now;
      try {
        const res = await fetch(`${BASE_PATH}/version.json?t=${now}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { id?: string; version?: string };
        if (!stopped && data.id && data.id !== MY_BUILD) setNext({ id: data.id, version: data.version ?? "" });
      } catch {
        // 인터넷이 끊겼거나 서버가 잠깐 안 될 때는 다음에 다시 확인
      }
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    const first = window.setTimeout(check, 3000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(first);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, []);

  if (!next || hiddenId === next.id) return null;

  return (
    <div className="update-notice" role="status" aria-live="polite">
      <span className="update-dot" aria-hidden="true" />
      <p className="update-text">
        <strong>새 버전{next.version ? ` v${next.version}` : ""}이 올라왔어요.</strong>
        <span> 새로고침하면 최신 기능으로 쓸 수 있어요. 입력한 내용은 그대로 남아요.</span>
      </p>
      <div className="update-actions">
        <button type="button" className="update-later" onClick={() => setHiddenId(next.id)}>
          나중에
        </button>
        <button type="button" className="update-reload" onClick={() => window.location.reload()}>
          새로고침
        </button>
      </div>
    </div>
  );
}
