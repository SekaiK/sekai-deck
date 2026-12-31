// 낮 12시·오후 3시·오후 8시(한국 시간, 뽑기 갱신 시각) 화면 갱신 예약.
// 정각에 한 번, 데이터가 늦게 올라온 경우를 대비해 1분 뒤에 한 번 더 갱신한다.
// 화면(첫 화면, 보유 카드, 덱 편성 도우미, 내실)은 한 번 만들어 두고 계속 재사용하다가,
// 이 시각에만 /api/revalidate를 불러 게임 데이터를 새로 받고 화면을 다시 만든다.
import { recordJob } from "./adminStats";

/** 갱신 시각 (한국 시간, [시, 분]) */
export const REFRESH_TIMES_KST: [number, number][] = [
  [12, 0],
  [12, 1],
  [15, 0],
  [15, 1],
  [20, 0],
  [20, 1],
];

declare global {
  // eslint-disable-next-line no-var
  var __sekaiRefreshSecret: string | undefined;
  // eslint-disable-next-line no-var
  var __sekaiRefreshTimer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * 같은 서버 안에서만 갱신을 부를 수 있게 하는 비밀 값.
 * 환경 변수 REFRESH_SECRET을 정해 두면 그 값으로 직접 갱신을 부를 수도 있음 (수동 갱신용)
 */
export function refreshSecret() {
  globalThis.__sekaiRefreshSecret ??= process.env.REFRESH_SECRET || globalThis.crypto.randomUUID();
  return globalThis.__sekaiRefreshSecret;
}

/** 다음 갱신 시각 (밀리초) */
export function nextRefreshAt(now = Date.now()) {
  const KST = 9 * 60 * 60 * 1000;
  const k = new Date(now + KST); // 한국 시간 기준 날짜·시각을 UTC 필드로 다룸
  const candidates: number[] = [];
  for (let day = 0; day <= 1; day++) {
    for (const [h, m] of REFRESH_TIMES_KST) {
      candidates.push(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + day, h, m) - KST);
    }
  }
  return Math.min(...candidates.filter((t) => t > now));
}

/** 다음 갱신 예정 시각 (관리자 화면용) */
export function scheduledRefreshAt() {
  return globalThis.__sekaiRefreshTimer ? nextRefreshAt() : null;
}

/** 화면 갱신 실행: 게임 데이터를 새로 받고 화면을 다시 만듦 (예약·관리자 수동 갱신 공용) */
export async function runServerRefresh(reason: "예약" | "수동" = "예약") {
  const port = process.env.PORT ?? "3000";
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/revalidate`, {
      method: "POST",
      headers: { "x-refresh-secret": refreshSecret() },
    });
    const msg = res.ok ? `${reason} 화면 갱신 완료` : `${reason} 갱신 실패 (${res.status})`;
    console.log(`[갱신] ${new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} ${msg}`);
    recordJob("refresh", res.ok, msg);
    return { ok: res.ok, message: msg };
  } catch (e) {
    console.error("[갱신] 화면 갱신 요청 실패", e);
    const msg = `${reason} 갱신 실패: ${(e as Error)?.message ?? "요청 실패"}`;
    recordJob("refresh", false, msg);
    return { ok: false, message: msg };
  }
}

export function startRefreshSchedule() {
  if (globalThis.__sekaiRefreshTimer) return;
  const schedule = () => {
    const at = nextRefreshAt();
    // 시계 오차로 정각보다 살짝 이르게 깨어나지 않도록 2초 여유
    const delay = at - Date.now() + 2000;
    globalThis.__sekaiRefreshTimer = setTimeout(async () => {
      await runServerRefresh("예약");
      schedule();
    }, delay);
    console.log(`[갱신] 다음 화면 갱신: ${new Date(at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}`);
  };
  schedule();
}
