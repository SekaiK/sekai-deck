// 관리자 화면에 보내는 서버 상태 모음 (서버 전용)
import "server-only";
import { promises as fs } from "fs";
import os from "os";
import { adminStore, apiSummary } from "./adminStats";
import { onlineCount } from "./online";
import { RANKING_DIR, RANKING_SOURCE, rankingStatus } from "./ranking";
import { scheduledRefreshAt } from "./refreshSchedule";
import { REGIONS } from "./region";
import { THUMB_CACHE_DIR, THUMB_SOURCE, lastThumbError, thumbMemoryCount } from "./thumbs";
import { PATCH_NOTES } from "./patchNotes";
import { latestPagesRun, pagesConfigured } from "./githubPages";

declare global {
  // eslint-disable-next-line no-var
  var __sekaiCpuSample: { at: number; usage: NodeJS.CpuUsage } | undefined;
}

/** 이 서버 프로그램의 CPU 사용률(%): 지난번 확인 뒤로 쓴 CPU 시간 / 흐른 시간 */
function cpuPercent() {
  const now = performance.now();
  const usage = process.cpuUsage();
  const prev = globalThis.__sekaiCpuSample;
  globalThis.__sekaiCpuSample = { at: now, usage };
  if (!prev || now - prev.at < 500) {
    // 처음이면 켜진 뒤 평균
    const up = process.uptime() * 1e6;
    return up > 0 ? ((usage.user + usage.system) / up) * 100 : null;
  }
  const used = usage.user - prev.usage.user + (usage.system - prev.usage.system);
  return (used / ((now - prev.at) * 1000)) * 100;
}

async function diskFree(dir: string) {
  try {
    const s = await fs.statfs(dir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

async function countFiles(dir: string) {
  try {
    return (await fs.readdir(dir)).length;
  } catch {
    return null;
  }
}

export async function serverStatus() {
  const mem = process.memoryUsage();
  const store = adminStore();
  const [disk, thumbFiles, pagesRun] = await Promise.all([diskFree(process.cwd()), countFiles(THUMB_CACHE_DIR), latestPagesRun()]);
  return {
    now: Date.now(),
    build: { id: process.env.NEXT_PUBLIC_BUILD_ID ?? "", version: PATCH_NOTES[0]?.version ?? "" },
    process: {
      startedAt: store.startedAt,
      uptimeSec: Math.round(process.uptime()),
      node: process.version,
      rss: mem.rss,
      heapUsed: mem.heapUsed,
      heapTotal: mem.heapTotal,
      cpu: cpuPercent(),
    },
    system: {
      totalMem: os.totalmem(),
      freeMem: os.freemem(),
      load: os.loadavg(),
      cpus: os.cpus().length,
      uptimeSec: Math.round(os.uptime()),
      disk,
    },
    ranking: { ...rankingStatus(), dir: RANKING_DIR },
    refresh: { next: scheduledRefreshAt(), last: store.jobs.get("refresh") ?? null },
    pages: {
      configured: pagesConfigured(),
      lastDispatch: store.jobs.get("pages-dispatch") ?? null,
      run: pagesRun?.run ?? null,
      error: pagesRun?.error ?? null,
    },
    apis: apiSummary(),
    online: onlineCount(),
    thumbs: { files: thumbFiles, memory: thumbMemoryCount(), lastError: lastThumbError },
  };
}

/** 바깥 연결 확인: 이 서버가 쓰는 원본들이 지금 응답하는지 */
export async function externalChecks() {
  const targets: { name: string; url: string }[] = [
    { name: "랭킹 원본 (Sekai Viewer, 한국)", url: `${RANKING_SOURCE}/event/live?region=kr` },
    { name: "랭킹 원본 (Sekai Viewer, 일본)", url: `${RANKING_SOURCE}/event/live?region=jp` },
    { name: "게임 데이터 (한국)", url: `${REGIONS.kr.masterBase}/versions.json` },
    { name: "게임 데이터 (일본)", url: `${REGIONS.jp.masterBase}/versions.json` },
    { name: "카드 이미지 원본", url: `${THUMB_SOURCE}/res001_no001_normal.webp` },
  ];
  return Promise.all(
    targets.map(async (t) => {
      const t0 = performance.now();
      try {
        const res = await fetch(t.url, {
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          },
        });
        // 본문은 다 받지 않음
        await res.body?.cancel().catch(() => undefined);
        return { name: t.name, ok: res.ok, status: res.status, ms: Math.round(performance.now() - t0), error: res.ok ? null : `응답 ${res.status}` };
      } catch (e) {
        return { name: t.name, ok: false, status: 0, ms: Math.round(performance.now() - t0), error: (e as Error)?.message ?? "연결 실패" };
      }
    }),
  );
}
