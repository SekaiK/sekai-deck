// 사이트(GitHub Pages) 다시 빌드: GitHub Actions의 배포 작업(pages.yml)을 지금 실행시킴 (서버 전용)
// 서버 환경 변수 GH_DISPATCH_TOKEN(저장소 Actions 쓰기 권한이 있는 토큰)이 있어야 함.
import "server-only";

const REPO = process.env.GH_REPO ?? "sekaik/sekai-deck";
const WORKFLOW = process.env.GH_WORKFLOW ?? "pages.yml";
const REF = process.env.GH_REF ?? "main";
const API = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}`;

function headers() {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${process.env.GH_DISPATCH_TOKEN ?? ""}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "sekai-deck-admin",
  };
}

export const pagesConfigured = () => Boolean(process.env.GH_DISPATCH_TOKEN);

/** 배포 작업 실행 요청 */
export async function dispatchPagesBuild(): Promise<{ ok: boolean; message: string }> {
  if (!pagesConfigured()) return { ok: false, message: "서버에 GH_DISPATCH_TOKEN이 없어서 사이트 빌드를 실행할 수 없어요." };
  try {
    const res = await fetch(`${API}/dispatches`, {
      method: "POST",
      headers: { ...headers(), "Content-Type": "application/json" },
      body: JSON.stringify({ ref: REF }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 204) {
      pagesRunCache = null;
      return { ok: true, message: "사이트 빌드를 시작했어요. 보통 3~5분 뒤에 반영돼요." };
    }
    const text = (await res.text()).slice(0, 200);
    return { ok: false, message: `GitHub 응답 ${res.status}: ${text}` };
  } catch (e) {
    return { ok: false, message: `GitHub 연결 실패: ${(e as Error)?.message ?? ""}` };
  }
}

export interface PagesRun {
  status: string;
  conclusion: string | null;
  event: string;
  createdAt: number;
  updatedAt: number;
  url: string;
}

let pagesRunCache: { at: number; run: PagesRun | null; error: string | null } | null = null;

/** 가장 최근 배포 작업 (30초 동안 재사용) */
export async function latestPagesRun(): Promise<{ run: PagesRun | null; error: string | null } | null> {
  if (!pagesConfigured()) return null;
  if (pagesRunCache && Date.now() - pagesRunCache.at < 30_000) return pagesRunCache;
  try {
    const res = await fetch(`${API}/runs?per_page=1`, { headers: headers(), signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (!res.ok) {
      pagesRunCache = { at: Date.now(), run: null, error: `GitHub 응답 ${res.status}` };
    } else {
      const j = (await res.json()) as {
        workflow_runs?: { status: string; conclusion: string | null; event: string; created_at: string; updated_at: string; html_url: string }[];
      };
      const r = j.workflow_runs?.[0];
      pagesRunCache = {
        at: Date.now(),
        error: null,
        run: r
          ? {
              status: r.status,
              conclusion: r.conclusion,
              event: r.event,
              createdAt: Date.parse(r.created_at),
              updatedAt: Date.parse(r.updated_at),
              url: r.html_url,
            }
          : null,
      };
    }
  } catch (e) {
    pagesRunCache = { at: Date.now(), run: null, error: (e as Error)?.message ?? "연결 실패" };
  }
  return pagesRunCache;
}
