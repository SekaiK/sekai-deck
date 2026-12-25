"use client";

// 이벤트 랭킹판 화면. 서버(구글 클라우드)가 10분마다 만들어 두는 live.json을 받아 보여 주고,
// 응답에 적힌 "다음 확인 시각"이 지나면 다시 받는다 (같은 버전이면 서버는 304만 보냄).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_BASE } from "../ApiBridge";
import { REGIONS, type Region } from "@/lib/region";
import type { RankingLive, RankRow } from "@/lib/ranking";
import PlayerPanel from "./PlayerPanel";
import RunCalculator from "./RunCalculator";
import type { MasterSnapshot } from "@/lib/master";
import type { SongOption } from "@/lib/songs";
import "./ranking.css";

const JUMPS = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
/** 너무 자주 받지 않게 최소 간격 */
const MIN_RETRY_MS = 60_000;

const kstTime = (t: number) =>
  new Date(t).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const kstClock = (t: number) =>
  new Date(t).toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false });

/** 1억 9012만 같은 읽기 쉬운 점수 */
function manText(n: number) {
  const eok = Math.floor(n / 1e8);
  const man = Math.floor((n % 1e8) / 1e4);
  if (eok > 0) return man > 0 ? `${eok}억 ${man.toLocaleString("ko-KR")}만` : `${eok}억`;
  if (man > 0) return `${man.toLocaleString("ko-KR")}만`;
  return n.toLocaleString("ko-KR");
}

function Gain({ v, unit }: { v: number | null; unit?: string }) {
  if (v === null) return <span className="rk-none">—</span>;
  if (v === 0) return <span className="rk-zero">0</span>;
  return (
    <span className="rk-gain">
      +{v.toLocaleString("ko-KR")}
      {unit && <small>{unit}</small>}
    </span>
  );
}

function RankMove({ row }: { row: RankRow }) {
  if (row.pr === null || row.pr === row.r) return null;
  const up = row.pr > row.r;
  return (
    <span className={up ? "rk-move up" : "rk-move down"} title={`약 1시간 전 ${row.pr}위`}>
      {up ? "▲" : "▼"}
      {Math.abs(row.pr - row.r)}
    </span>
  );
}

function Player({ row }: { row: RankRow }) {
  const [broken, setBroken] = useState(false);
  const img = row.c?.img && !broken ? `${API_BASE}/api/thumb/${row.c.img}` : null;
  return (
    <div className="rk-player">
      {img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img} alt="" width={40} height={40} loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className="rk-noimg" />
      )}
      <div className="rk-names">
        <span className="rk-name">{row.n || "(이름 없음)"}</span>
        {row.w && <span className="rk-word">{row.w}</span>}
      </div>
    </div>
  );
}

type Status = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok" };

export default function RankingBoard({ region, snapshot, songs }: { region: Region; snapshot: MasterSnapshot; songs: SongOption[] }) {
  const [data, setData] = useState<RankingLive | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [now, setNow] = useState(() => Date.now());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 눌러서 기록을 볼 유저(또는 보더)
  const [picked, setPicked] = useState<RankRow | null>(null);
  const openRow = (row: RankRow) => setPicked(row);
  // 이벤런 계산기: 펼침 여부(기억), 랭킹판에서 목표로 고른 등수
  const [calcOpen, setCalcOpen] = useState(false);
  const [pickRank, setPickRank] = useState<{ r: number } | null>(null);
  useEffect(() => {
    try {
      setCalcOpen(localStorage.getItem("sekai-deck-kr:run-calc-open") === "1");
    } catch {
      // 무시
    }
  }, []);
  const toggleCalc = (open: boolean) => {
    setCalcOpen(open);
    try {
      localStorage.setItem("sekai-deck-kr:run-calc-open", open ? "1" : "0");
    } catch {
      // 무시
    }
  };
  const targetRank = (r: number) => {
    setPicked(null);
    toggleCalc(true);
    setPickRank({ r });
    setTimeout(() => document.getElementById("rk-calc")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const rowProps = (row: RankRow) => ({
    role: "button" as const,
    tabIndex: 0,
    onClick: () => openRow(row),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openRow(row);
      }
    },
    title: "눌러서 시간대별 점수 보기",
  });

  const load = useCallback(async () => {
    try {
      // 전체 주소로 보내 추가 헤더 없이 요청 (사전 확인 요청 없이 Nginx 캐시·304를 그대로 쓰게)
      const res = await fetch(`${API_BASE}/api/ranking/${region}/live.json`, { cache: "no-cache" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `서버 응답 ${res.status}`);
      }
      const json = (await res.json()) as RankingLive;
      setData(json);
      setStatus({ kind: "ok" });
      return json;
    } catch (e) {
      setStatus({ kind: "error", message: (e as Error).message === "Failed to fetch" ? "서버에 연결하지 못했어요." : (e as Error).message });
      return null;
    }
  }, [region]);

  // 다음 확인 시각이 지나면 다시 받기. 화면이 숨겨져 있으면 다시 보일 때 받음
  useEffect(() => {
    let stop = false;
    const plan = (next: number | null) => {
      if (stop) return;
      if (timer.current) clearTimeout(timer.current);
      const delay = next ? Math.max(MIN_RETRY_MS, next - Date.now() + 20_000) : 5 * 60_000;
      timer.current = setTimeout(tick, delay);
    };
    const tick = async () => {
      if (document.visibilityState === "hidden") return; // 보일 때 onShow에서 다시
      const json = await load();
      plan(json?.nextCheckAt ?? null);
    };
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      tick();
    };
    tick();
    document.addEventListener("visibilitychange", onShow);
    const clock = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      stop = true;
      if (timer.current) clearTimeout(timer.current);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [load]);

  const top = useMemo(() => data?.rows.filter((r) => r.r <= 100) ?? [], [data]);
  const borders = useMemo(() => data?.rows.filter((r) => r.r > 100) ?? [], [data]);

  const phase = data
    ? now < data.startAt
      ? "준비 중"
      : now <= data.aggregateAt
        ? "진행 중"
        : "종료"
    : "";
  const progress =
    data && data.aggregateAt > data.startAt ? Math.min(1, Math.max(0, (now - data.startAt) / (data.aggregateAt - data.startAt))) : 0;
  // 진행 중인데 Sekai Viewer 기록이 오래됐으면 알림
  const stale = data?.updatedAt && phase === "진행 중" && now - data.updatedAt > 50 * 60 * 1000;

  const jump = (rank: number | "border") => {
    const el = document.getElementById(rank === "border" ? "rk-border" : `rk-${rank}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="page ranking">
      <header className="masthead">
        <h1>이벤트 랭킹판</h1>
        <p className="sub">
          {REGIONS[region].label} · Sekai Viewer 순위를 이벤트 중에는 3분마다 확인해서 보여 줘요.
        </p>
      </header>

      {status.kind === "loading" && !data && <p className="rk-msg">랭킹을 불러오는 중이에요…</p>}
      {status.kind === "error" && (
        <p className="rk-msg rk-error">
          랭킹을 불러오지 못했어요. {status.message}
          <button type="button" onClick={() => load()}>
            다시 시도
          </button>
        </p>
      )}

      {data && (
        <>
          <section className="rk-event">
            <div className="rk-event-top">
              <span className={`rk-phase ${phase === "진행 중" ? "live" : ""}`}>{phase}</span>
              <h2>{data.eventName || "이벤트 정보 없음"}</h2>
            </div>
            {data.startAt > 0 && (
              <>
                <div className="rk-bar" aria-label={`진행률 ${(progress * 100).toFixed(1)}%`}>
                  <span style={{ width: `${progress * 100}%` }} />
                </div>
                <p className="rk-period">
                  {kstTime(data.startAt)} ~ {kstTime(data.aggregateAt)} · 진행률 {(progress * 100).toFixed(1)}%
                </p>
              </>
            )}
            <p className="rk-updated">
              {data.updatedAt ? <>순위 기록 {kstTime(data.updatedAt)}</> : "아직 순위 기록이 없어요"}
              {data.hourAt && <> · 증가량은 {kstClock(data.hourAt)} 기록과 비교</>}
              {data.nextCheckAt > 0 && phase !== "종료" && <> · 다음 확인 {kstClock(data.nextCheckAt)}</>}
            </p>
            {stale && <p className="rk-note">Sekai Viewer 기록이 늦어지고 있어요. 새 기록이 올라오면 자동으로 바뀌어요.</p>}
            {data.error && <p className="rk-note">마지막 확인에 실패했어요 ({data.error}). 이전 순위를 보여 주고 있어요.</p>}
          </section>

          <section id="rk-calc" className={`rk-calc ${calcOpen ? "open" : ""}`}>
            <button type="button" className="rk-calc-toggle" aria-expanded={calcOpen} onClick={() => toggleCalc(!calcOpen)}>
              <span>
                <strong>이벤런 계산기</strong>
                <small>내 점수에서 원하는 등수까지 몇 판이 필요한지</small>
              </span>
              <span aria-hidden="true">{calcOpen ? "접기 ▲" : "펼치기 ▼"}</span>
            </button>
            {calcOpen && (
              <RunCalculator region={region} snapshot={snapshot} songs={songs} eventId={data.eventId} rows={data.rows} pickRank={pickRank} />
            )}
          </section>

          <nav className="rk-jumps" aria-label="등수로 이동">
            {JUMPS.map((r) => (
              <button key={r} type="button" onClick={() => jump(r)}>
                {r}위
              </button>
            ))}
            {borders.length > 0 && (
              <button type="button" onClick={() => jump("border")}>
                보더
              </button>
            )}
          </nav>

          {top.length > 0 && <p className="hint">유저를 누르면 점수 그래프와 시간대별로 늘어난 점수를 볼 수 있어요.</p>}
          {top.length > 0 && (
            <div className="rk-table">
              <div className="rk-row rk-head">
                <span>등수</span>
                <span>플레이어</span>
                <span className="rk-num">
                  점수
                </span>
                <span className="rk-num">
                  1시간
                </span>
                <span className="rk-num rk-col-prev">
                  직전 기록 대비
                </span>
              </div>
              {top.map((row) => (
                <div key={row.r} id={`rk-${row.r}`} className={`rk-row rk-click ${row.r <= 3 ? `rk-top${row.r}` : ""}`} {...rowProps(row)}>
                  <span className="rk-rank">
                    {row.r}
                    <RankMove row={row} />
                  </span>
                  <span>
                    <Player row={row} />
                  </span>
                  <span className="rk-num">
                    <span className="rk-score">{row.s.toLocaleString("ko-KR")}</span>
                    <span className="rk-man">{manText(row.s)}</span>
                  </span>
                  <span className="rk-num">
                    <Gain v={row.h} />
                  </span>
                  <span className="rk-num rk-col-prev">
                    <Gain v={row.d} />
                  </span>
                </div>
              ))}
            </div>
          )}

          {borders.length > 0 && (
            <>
              <h2 id="rk-border" className="rk-h">
                보더
              </h2>
              <p className="hint">등수마다 그 자리에 있는 사람의 점수예요. 증가량은 같은 등수의 점수 차이예요.</p>
              <div className="rk-table">
                <div className="rk-row rk-head">
                  <span>등수</span>
                  <span>플레이어</span>
                  <span className="rk-num">
                    점수
                  </span>
                  <span className="rk-num">
                    1시간
                  </span>
                  <span className="rk-num rk-col-prev">
                    직전 기록 대비
                  </span>
                </div>
                {borders.map((row) => (
                  <div key={row.r} className="rk-row rk-click" {...rowProps(row)}>
                    <span className="rk-rank">
                      {row.r.toLocaleString("ko-KR")}
                    </span>
                    <span>
                      <Player row={row} />
                    </span>
                    <span className="rk-num">
                      <span className="rk-score">{row.s.toLocaleString("ko-KR")}</span>
                      <span className="rk-man">{manText(row.s)}</span>
                    </span>
                    <span className="rk-num">
                      <Gain v={row.h} />
                    </span>
                    <span className="rk-num rk-col-prev">
                      <Gain v={row.d} />
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {picked && (
            <PlayerPanel region={region} row={picked} onClose={() => setPicked(null)} onTarget={() => targetRank(picked.r)} />
          )}

          <p className="rk-source">
            순위 자료: <a href="https://sekai.best/eventtracker" target="_blank" rel="noreferrer">Sekai Viewer</a> (이벤트 중 3분마다 확인)
          </p>
        </>
      )}
    </main>
  );
}
