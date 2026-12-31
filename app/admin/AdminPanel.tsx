"use client";

// 관리자 화면: 서버 기능이 잘 돌아가는지 한눈에 보기
import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "@/app/ApiBridge";

const TOKEN_KEY = "sekai-deck-kr:admin-token";
const AUTO_MS = 30_000;

type Level = "ok" | "warn" | "bad" | "off";

interface ApiRow {
  name: string;
  total: number;
  errors: number;
  clientErrors: number;
  avgMs: number | null;
  hour: { n: number; err: number; avgMs: number | null };
  lastAt: number | null;
  lastError: { at: number; status: number; message: string } | null;
}

interface RankRegion {
  region: string;
  eventId: number | null;
  eventName: string;
  startAt: number;
  aggregateAt: number;
  live: boolean;
  checkedAt: number | null;
  updatedAt: number | null;
  nextCheckAt: number | null;
  error: string | null;
  rows: number;
  snaps: number;
  files: number;
}

interface Status {
  now: number;
  build: { id: string; version: string };
  process: { startedAt: number; uptimeSec: number; node: string; rss: number; heapUsed: number; heapTotal: number; cpu: number | null };
  system: {
    totalMem: number;
    freeMem: number;
    load: number[];
    cpus: number;
    uptimeSec: number;
    disk: { free: number; total: number } | null;
  };
  ranking: { enabled: boolean; running: boolean; dir: string; regions: RankRegion[] };
  refresh: { next: number | null; last: { at: number; ok: boolean; message: string } | null };
  pages: {
    configured: boolean;
    lastDispatch: { at: number; ok: boolean; message: string } | null;
    run: { status: string; conclusion: string | null; event: string; createdAt: number; updatedAt: number; url: string } | null;
    error: string | null;
  };
  apis: ApiRow[];
  online: number;
  thumbs: { files: number | null; memory: number; lastError: string | null };
  checks: { name: string; ok: boolean; status: number; ms: number; error: string | null }[] | null;
}

const API_LABEL: Record<string, string> = {
  recommend: "덱 계산 (서버 계산)",
  "match-cards": "스크린샷 카드 대조",
  "area-items": "에어리어 아이템 인식",
  thumb: "카드 이미지",
  ranking: "랭킹판 파일",
  online: "접속자 수",
};

type RefreshTarget = "both" | "server" | "site";
const TARGET_TEXT: Record<RefreshTarget, string> = { both: "서버 + 사이트", server: "서버만", site: "사이트만" };

/** GitHub Actions 실행 상태 → 글 */
function runText(r: NonNullable<Status["pages"]["run"]>) {
  const how = r.event === "schedule" ? "예약" : r.event === "workflow_dispatch" ? "수동" : r.event === "push" ? "깃 푸시" : r.event;
  if (r.status !== "completed") return `${how} 빌드 진행 중 (${r.status === "queued" ? "대기" : "실행"})`;
  return `${how} 빌드 ${r.conclusion === "success" ? "성공" : r.conclusion === "cancelled" ? "취소됨" : "실패"}`;
}
function pagesLevel(p: Status["pages"]): Level {
  if (!p.configured) return "off";
  if (p.error) return "warn";
  if (p.run?.status === "completed" && p.run.conclusion !== "success" && p.run.conclusion !== "cancelled") return "bad";
  return "ok";
}

const LEVEL_TEXT: Record<Level, string> = { ok: "정상", warn: "주의", bad: "문제", off: "꺼짐" };

const mb = (b: number) => `${Math.round(b / 1024 / 1024)}MB`;
const gb = (b: number) => `${(b / 1024 / 1024 / 1024).toFixed(1)}GB`;
const kst = (t: number | null | undefined) =>
  t ? new Date(t).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";
function ago(t: number | null | undefined, now: number) {
  if (!t) return "-";
  const s = Math.round((now - t) / 1000);
  if (s < 0) return -s < 3600 ? `${Math.ceil(-s / 60)}분 뒤` : `${Math.floor(-s / 3600)}시간 ${Math.floor((-s % 3600) / 60)}분 뒤`;
  if (s < 60) return `${s}초 전`;
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분 전`;
  return `${Math.floor(s / 86400)}일 전`;
}
function duration(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d}일 ${h}시간` : h ? `${h}시간 ${m}분` : `${m}분`;
}
const worst = (...ls: Level[]): Level => (ls.includes("bad") ? "bad" : ls.includes("warn") ? "warn" : ls.every((l) => l === "off") ? "off" : "ok");

// ---------- 상태 판정 ----------
function serverLevel(s: Status): Level {
  const used = 1 - s.system.freeMem / s.system.totalMem;
  const diskUsed = s.system.disk ? 1 - s.system.disk.free / s.system.disk.total : 0;
  const cpu = s.process.cpu ?? 0;
  if (used > 0.95 || diskUsed > 0.95 || cpu > 90) return "bad";
  if (used > 0.85 || diskUsed > 0.85 || cpu > 60) return "warn";
  return "ok";
}
function rankLevel(r: RankRegion, now: number, enabled: boolean): Level {
  if (!enabled) return "off";
  if (r.error) return "bad";
  if (!r.checkedAt) return "warn";
  // 다음 확인 예정에서 5분 넘게 지났으면 수집이 멈춘 것
  if (r.nextCheckAt && now - r.nextCheckAt > 5 * 60 * 1000) return "bad";
  return "ok";
}
function refreshLevel(s: Status): Level {
  if (!s.refresh.next) return "bad";
  if (s.refresh.last && !s.refresh.last.ok) return "bad";
  return "ok";
}
function apiLevel(a: ApiRow): Level {
  if (a.hour.err === 0) return "ok";
  return a.hour.n > 0 && a.hour.err / a.hour.n > 0.2 ? "bad" : "warn";
}
function checksLevel(c: Status["checks"]): Level {
  if (!c) return "off";
  return c.every((x) => x.ok) ? "ok" : c.some((x) => x.ok) ? "warn" : "bad";
}

export default function AdminPanel() {
  const [token, setToken] = useState("");
  const [input, setInput] = useState("");
  const [remember, setRemember] = useState(true);
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [auto, setAuto] = useState(true);
  const [checks, setChecks] = useState<Status["checks"]>(null);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [siteBuild, setSiteBuild] = useState<{ id: string; version: string } | null>(null);
  const busy = useRef(false);
  const [refreshing, setRefreshing] = useState<RefreshTarget | null>(null);
  const [refreshMsg, setRefreshMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    try {
      const t = localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY) ?? "";
      if (t) setToken(t);
    } catch {
      // 저장소를 못 쓰면 매번 입력
    }
    // 지금 보고 있는 사이트(GitHub Pages)의 빌드 → 서버 빌드와 비교
    const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");
    fetch(`${base}/version.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => v && setSiteBuild(v))
      .catch(() => undefined);
  }, []);

  const load = useCallback(
    async (withChecks = false, tk = token) => {
      if (!tk || busy.current) return;
      busy.current = true;
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE}/api/admin/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: tk, check: withChecks }),
          cache: "no-store",
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          setError(body?.error ?? `서버 응답 ${res.status}`);
          if (res.status === 401 || res.status === 404) {
            setToken("");
            setData(null);
            try {
              localStorage.removeItem(TOKEN_KEY);
              sessionStorage.removeItem(TOKEN_KEY);
            } catch {
              // 무시
            }
          }
          return;
        }
        setError("");
        setData(body as Status);
        if (withChecks) {
          setChecks((body as Status).checks);
          setCheckedAt(Date.now());
        }
      } catch {
        setError("서버에 연결하지 못했어요. 서버가 꺼져 있거나 인터넷 연결이 끊겼을 수 있어요.");
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [token],
  );

  // 처음 들어오면 바깥 연결 확인까지 한 번
  useEffect(() => {
    if (token) load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!token || !auto) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load(false);
    }, AUTO_MS);
    return () => clearInterval(id);
  }, [token, auto, load]);

  const manualRefresh = async (target: RefreshTarget) => {
    if (refreshing) return;
    setRefreshing(target);
    setRefreshMsg(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, target }),
        cache: "no-store",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setRefreshMsg({ ok: false, text: body?.error ?? `서버 응답 ${res.status}` });
      } else {
        const parts: string[] = [];
        let ok = true;
        if (body?.server) {
          parts.push(`서버: ${body.server.ok ? "갱신 완료" : body.server.message}`);
          ok &&= body.server.ok;
        }
        if (body?.site) {
          parts.push(`사이트: ${body.site.message}`);
          ok &&= body.site.ok;
        }
        setRefreshMsg({ ok, text: parts.join(" · ") });
      }
    } catch {
      setRefreshMsg({ ok: false, text: "서버에 연결하지 못했어요." });
    } finally {
      setRefreshing(null);
      load(false);
    }
  };

  const login = (e: React.FormEvent) => {
    e.preventDefault();
    const t = input.trim();
    if (!t) return;
    try {
      (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, t);
    } catch {
      // 무시
    }
    setInput("");
    setToken(t);
  };

  const logout = () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // 무시
    }
    setToken("");
    setData(null);
    setChecks(null);
  };

  if (!token || !data) {
    return (
      <main className="page admin">
        <header className="masthead">
          <h1>관리자</h1>
        </header>
        <form className="ad-login" onSubmit={login}>
          <label htmlFor="ad-token">관리자 비밀번호</label>
          <input
            id="ad-token"
            type="password"
            autoComplete="current-password"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
          />
          <label className="ad-remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />이 브라우저에서 기억하기
          </label>
          <button type="submit" className="button-link" disabled={loading || !input.trim()}>
            {loading ? "확인 중…" : "들어가기"}
          </button>
          {error && <p className="ad-error">{error}</p>}
        </form>
      </main>
    );
  }

  const s = data;
  const now = s.now;
  const rankLevels = s.ranking.regions.map((r) => rankLevel(r, now, s.ranking.enabled));
  const apiLevels = s.apis.map(apiLevel);
  const overall = worst(serverLevel(s), ...rankLevels, refreshLevel(s), ...apiLevels, checks ? checksLevel(checks) : "ok");
  const memUsed = 1 - s.system.freeMem / s.system.totalMem;
  const buildSame = siteBuild ? siteBuild.id === s.build.id : null;

  return (
    <main className="page admin">
      <header className="masthead ad-head">
        <div>
          <h1>관리자</h1>
          <p className="sub">
            서버 기준 {kst(s.now)} · 30초마다 자동 새로고침 {auto ? "켜짐" : "꺼짐"}
          </p>
        </div>
        <div className="ad-actions">
          <button type="button" className="ad-btn" onClick={() => load(false)} disabled={loading}>
            새로고침
          </button>
          <button type="button" className="ad-btn" onClick={() => load(true)} disabled={loading}>
            바깥 연결 확인
          </button>
          <label className="ad-remember">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            자동 새로고침
          </label>
          <button type="button" className="ad-btn ad-ghost" onClick={logout}>
            나가기
          </button>
        </div>
      </header>

      {error && <p className="ad-error">{error}</p>}

      <section className={`ad-overall ad-${overall}`}>
        <Dot level={overall} />
        <strong>{overall === "ok" ? "모든 서버 기능이 정상이에요" : overall === "warn" ? "확인해 볼 항목이 있어요" : "문제가 있는 항목이 있어요"}</strong>
      </section>

      <div className="ad-grid">
        <Card title="서버" level={serverLevel(s)}>
          <Rows
            rows={[
              ["켜진 지", `${duration(s.process.uptimeSec)} (${kst(s.process.startedAt)})`],
              ["CPU (사이트)", s.process.cpu === null ? "-" : `${s.process.cpu.toFixed(1)}%`],
              ["부하 (1·5·15분)", `${s.system.load.map((x) => x.toFixed(2)).join(" · ")} (코어 ${s.system.cpus}개)`],
              ["메모리 (사이트)", `${mb(s.process.rss)} (힙 ${mb(s.process.heapUsed)} / ${mb(s.process.heapTotal)})`],
              ["메모리 (전체)", `${Math.round(memUsed * 100)}% 사용 · 남은 ${mb(s.system.freeMem)} / ${mb(s.system.totalMem)}`],
              ["디스크", s.system.disk ? `남은 ${gb(s.system.disk.free)} / ${gb(s.system.disk.total)}` : "-"],
              ["컴퓨터 켜진 지", duration(s.system.uptimeSec)],
              ["Node", s.process.node],
            ]}
          />
        </Card>

        <Card title="버전" level={buildSame === false ? "warn" : "ok"}>
          <Rows
            rows={[
              ["서버 빌드", `${s.build.id || "-"} (v${s.build.version})`],
              ["사이트 빌드", siteBuild ? `${siteBuild.id || "-"} (v${siteBuild.version})` : "확인 못 함"],
              ["비교", buildSame === null ? "-" : buildSame ? "같은 버전이에요" : "서버와 사이트 버전이 달라요 (서버 업데이트 필요할 수 있음)"],
            ]}
          />
        </Card>

        {s.ranking.regions.map((r, i) => (
          <Card key={r.region} title={`랭킹 수집 · ${r.region === "kr" ? "한국" : "일본"}`} level={rankLevels[i]}>
            <Rows
              rows={[
                ["이벤트", r.eventId ? `${r.eventId} ${r.eventName}` : "-"],
                ["상태", !s.ranking.enabled ? "꺼짐 (RANKING_DISABLED)" : r.live ? "이벤트 진행 중 (3분마다 확인)" : "이벤트 없음 (10분마다 확인)"],
                ["마지막 확인", `${kst(r.checkedAt)} (${ago(r.checkedAt, now)})`],
                ["순위 기록 시각", `${kst(r.updatedAt)} (${ago(r.updatedAt, now)})`],
                ["다음 확인", `${kst(r.nextCheckAt)}`],
                ["순위 · 기록 · 파일", `${r.rows}줄 · ${r.snaps}개 · ${r.files}개`],
                ["오류", r.error ?? "없음"],
              ]}
            />
          </Card>
        ))}

        <Card title="데이터 갱신 예약 (12시 · 15시 · 20시)" level={refreshLevel(s)}>
          <Rows
            rows={[
              ["다음 갱신", s.refresh.next ? `${kst(s.refresh.next)} (${ago(s.refresh.next, now)})` : "예약 없음 (서버를 다시 켜 보세요)"],
              ["마지막 갱신", s.refresh.last ? `${kst(s.refresh.last.at)} · ${s.refresh.last.ok ? "성공" : "실패"}` : "서버가 켜진 뒤 아직 없음"],
              ["내용", s.refresh.last?.message ?? "-"],
            ]}
          />
        </Card>

        <Card title="이벤트 데이터 수동 갱신" level={pagesLevel(s.pages) === "bad" ? "bad" : refreshMsg && !refreshMsg.ok ? "warn" : "ok"}>
          <p className="ad-help">
            덱 편성 도우미·목표 덱·완덱 표의 이벤트와 카드 정보를 지금 새로 받아요. 서버는 바로 끝나고, 사이트는 다시 빌드해서 3~5분 뒤에 반영돼요.
          </p>
          <div className="ad-refresh">
            {(["both", "server", "site"] as RefreshTarget[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`ad-btn${t === "both" ? " ad-primary" : ""}`}
                onClick={() => manualRefresh(t)}
                disabled={refreshing !== null || (t !== "server" && !s.pages.configured)}
              >
                {refreshing === t ? "갱신 중…" : `${TARGET_TEXT[t]} 갱신`}
              </button>
            ))}
          </div>
          {refreshMsg && <p className={refreshMsg.ok ? "ad-okmsg" : "ad-error"}>{refreshMsg.text}</p>}
          <Rows
            rows={[
              [
                "사이트 빌드",
                !s.pages.configured
                  ? "서버에 GH_DISPATCH_TOKEN이 없어서 꺼져 있어요"
                  : s.pages.run
                    ? `${runText(s.pages.run)} · ${kst(s.pages.run.createdAt)} (${ago(s.pages.run.createdAt, now)})`
                    : (s.pages.error ?? "기록 없음"),
              ],
              ["마지막 수동 요청", s.pages.lastDispatch ? `${kst(s.pages.lastDispatch.at)} · ${s.pages.lastDispatch.ok ? "성공" : "실패"}` : "-"],
            ]}
          />
          {s.pages.run && (
            <a className="ad-link" href={s.pages.run.url} target="_blank" rel="noreferrer">
              GitHub에서 빌드 기록 보기 →
            </a>
          )}
        </Card>

        <Card title="접속 · 카드 이미지" level={s.thumbs.lastError ? "warn" : "ok"}>
          <Rows
            rows={[
              ["지금 접속자", `${s.online}명`],
              ["저장된 카드 이미지", s.thumbs.files === null ? "-" : `${s.thumbs.files.toLocaleString()}장 (메모리 ${s.thumbs.memory}장)`],
              ["이미지 마지막 오류", s.thumbs.lastError ?? "없음"],
            ]}
          />
        </Card>
      </div>

      <Card title="API 요청 (최근 1시간 / 서버 켜진 뒤)" level={worst(...apiLevels, "ok")} wide>
        {s.apis.length === 0 ? (
          <p className="ad-empty">서버가 켜진 뒤 아직 요청이 없어요.</p>
        ) : (
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead>
                <tr>
                  <th>기능</th>
                  <th>1시간 요청</th>
                  <th>1시간 오류</th>
                  <th>1시간 평균</th>
                  <th>전체 요청</th>
                  <th>전체 오류</th>
                  <th>마지막 요청</th>
                  <th>마지막 오류</th>
                </tr>
              </thead>
              <tbody>
                {s.apis
                  .slice()
                  .sort((a, b) => b.hour.n - a.hour.n)
                  .map((a) => (
                    <tr key={a.name}>
                      <td>
                        <Dot level={apiLevel(a)} /> {API_LABEL[a.name] ?? a.name}
                      </td>
                      <td>{a.hour.n.toLocaleString()}</td>
                      <td className={a.hour.err ? "ad-red" : ""}>{a.hour.err}</td>
                      <td>{a.hour.avgMs === null ? "-" : `${a.hour.avgMs}ms`}</td>
                      <td>{a.total.toLocaleString()}</td>
                      <td>
                        {a.errors}
                        {a.clientErrors ? <small> (잘못된 요청 {a.clientErrors})</small> : null}
                      </td>
                      <td>{ago(a.lastAt, now)}</td>
                      <td className="ad-errmsg">{a.lastError ? `${ago(a.lastError.at, now)} · ${a.lastError.status} ${a.lastError.message}` : "-"}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="바깥 연결 확인" level={checksLevel(checks)} wide>
        {!checks ? (
          <p className="ad-empty">&apos;바깥 연결 확인&apos;을 누르면 서버가 쓰는 원본 사이트들이 지금 응답하는지 확인해요.</p>
        ) : (
          <>
            <ul className="ad-checks">
              {checks.map((c) => (
                <li key={c.name}>
                  <Dot level={c.ok ? "ok" : "bad"} /> {c.name} <span className="ad-muted">· {c.ok ? `${c.ms}ms` : c.error}</span>
                </li>
              ))}
            </ul>
            <p className="ad-muted">확인한 시각: {kst(checkedAt)}</p>
          </>
        )}
      </Card>
    </main>
  );
}

function Dot({ level }: { level: Level }) {
  return <span className={`ad-dot ad-${level}`} role="img" aria-label={LEVEL_TEXT[level]} title={LEVEL_TEXT[level]} />;
}

function Card({ title, level, wide, children }: { title: string; level: Level; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={`ad-card${wide ? " ad-wide" : ""}`}>
      <h2>
        <Dot level={level} /> {title} <span className={`ad-tag ad-${level}`}>{LEVEL_TEXT[level]}</span>
      </h2>
      {children}
    </section>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="ad-rows">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
