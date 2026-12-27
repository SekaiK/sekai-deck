// 관리자 화면용 서버 기록 (서버 메모리에만, 서버를 다시 켜면 0부터).
// API마다 요청 수·오류 수·응답 시간을 분 단위로 1시간치 모아 두고, 예약 작업의 마지막 결과를 남긴다.
import "server-only";

const MINUTE = 60_000;
const KEEP_MINUTES = 60;

interface Bucket {
  m: number;
  n: number;
  err: number;
  ms: number;
}

export interface ApiStat {
  total: number;
  errors: number;
  clientErrors: number;
  totalMs: number;
  lastAt: number | null;
  lastError: { at: number; status: number; message: string } | null;
  buckets: Bucket[];
}

export interface JobResult {
  at: number;
  ok: boolean;
  message: string;
}

interface Store {
  startedAt: number;
  apis: Map<string, ApiStat>;
  jobs: Map<string, JobResult>;
}

declare global {
  // eslint-disable-next-line no-var
  var __sekaiAdminStats: Store | undefined;
}

export function adminStore(): Store {
  globalThis.__sekaiAdminStats ??= { startedAt: Date.now(), apis: new Map(), jobs: new Map() };
  return globalThis.__sekaiAdminStats;
}

function statOf(name: string): ApiStat {
  const s = adminStore();
  let st = s.apis.get(name);
  if (!st) {
    st = { total: 0, errors: 0, clientErrors: 0, totalMs: 0, lastAt: null, lastError: null, buckets: [] };
    s.apis.set(name, st);
  }
  return st;
}

/** 요청 한 번 기록. 500번대 응답·예외는 오류, 400번대는 잘못된 요청으로 따로 셈 */
export function recordApi(name: string, status: number, ms: number, message = "") {
  const st = statOf(name);
  const now = Date.now();
  const m = Math.floor(now / MINUTE);
  const isErr = status >= 500;
  st.total++;
  st.totalMs += ms;
  st.lastAt = now;
  if (isErr) {
    st.errors++;
    st.lastError = { at: now, status, message: message.slice(0, 300) };
  } else if (status >= 400 && status !== 404) st.clientErrors++;
  let b = st.buckets[st.buckets.length - 1];
  if (!b || b.m !== m) {
    b = { m, n: 0, err: 0, ms: 0 };
    st.buckets.push(b);
    while (st.buckets.length && st.buckets[0].m <= m - KEEP_MINUTES) st.buckets.shift();
  }
  b.n++;
  b.ms += ms;
  if (isErr) b.err++;
}

/** 라우트 처리 함수를 감싸서 요청마다 기록 */
export function withStats<A extends unknown[]>(name: string, handler: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    const t0 = performance.now();
    try {
      const res = await handler(...args);
      let msg = "";
      if (res.status >= 500) {
        try {
          msg = (await res.clone().text()).slice(0, 300);
        } catch {
          // 본문을 못 읽어도 상태만 기록
        }
      }
      recordApi(name, res.status, performance.now() - t0, msg);
      return res;
    } catch (e) {
      recordApi(name, 500, performance.now() - t0, (e as Error)?.message ?? String(e));
      throw e;
    }
  };
}

/** 예약 작업(화면 갱신 등)의 마지막 결과 */
export function recordJob(name: string, ok: boolean, message = "") {
  adminStore().jobs.set(name, { at: Date.now(), ok, message: message.slice(0, 300) });
}

/** 최근 1시간 요약 */
export function apiSummary() {
  const now = Math.floor(Date.now() / MINUTE);
  return [...adminStore().apis.entries()].map(([name, st]) => {
    const recent = st.buckets.filter((b) => b.m > now - KEEP_MINUTES);
    const hourN = recent.reduce((s, b) => s + b.n, 0);
    const hourErr = recent.reduce((s, b) => s + b.err, 0);
    const hourMs = recent.reduce((s, b) => s + b.ms, 0);
    return {
      name,
      total: st.total,
      errors: st.errors,
      clientErrors: st.clientErrors,
      avgMs: st.total ? Math.round(st.totalMs / st.total) : null,
      hour: { n: hourN, err: hourErr, avgMs: hourN ? Math.round(hourMs / hourN) : null },
      lastAt: st.lastAt,
      lastError: st.lastError,
    };
  });
}
