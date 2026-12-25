"use client";

// 랭킹판에서 유저(또는 보더 등수)를 눌렀을 때 뜨는 창.
// 서버가 새 기록마다 만들어 두는 player-등수.json / border-등수.json을 받아
// 요약(시속·추정 판수), 점수 그래프, 날짜별 판수·플레이 시간, 시간대별 점수를 보여 준다.
import { useEffect, useMemo, useState } from "react";
import { API_BASE } from "../ApiBridge";
import type { Region } from "@/lib/region";
import type { RankRow } from "@/lib/ranking";
import type { BorderFile, PlayerFile } from "@/lib/rankingPlayers";

const HOUR = 60 * 60 * 1000;
const KST = 9 * HOUR;

const fmt = (n: number) => n.toLocaleString("ko-KR");
/** 1억 2,345만 / 4만 같은 짧은 점수 */
function short(n: number) {
  const eok = Math.floor(n / 1e8);
  const man = Math.round((n % 1e8) / 1e4);
  if (eok > 0) return man > 0 ? `${eok}억 ${fmt(man)}만` : `${eok}억`;
  if (n >= 1e4) return `${fmt(Math.round(n / 1e4))}만`;
  return fmt(n);
}
/** 한국 시간 기준 날짜 열쇠 "2026-12-15" */
const dayKey = (t: number) => new Date(t + KST).toISOString().slice(0, 10);
const dayLabel = (key: string) => {
  const d = new Date(`${key}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${"일월화수목금토"[d.getUTCDay()]})`;
};
const kst = (t: number) =>
  new Date(t).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const playText = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}시간 ${min % 60}분` : `${min}분`);

function ScoreChart({ points }: { points: [number, number][] }) {
  if (points.length < 2) return null;
  const W = 520;
  const H = 120;
  const t0 = points[0][0];
  const t1 = points[points.length - 1][0];
  const min = Math.min(...points.map((p) => p[1]));
  const max = Math.max(...points.map((p) => p[1]));
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
  const y = (s: number) => H - 6 - ((s - min) / Math.max(1, max - min)) * (H - 12);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  return (
    <svg className="pp-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="점수 추이">
      <path d={`${d}L${W},${H}L0,${H}Z`} className="pp-area" />
      <path d={d} className="pp-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

type Loaded = PlayerFile | BorderFile;
type Hour = { h: number; gain: number; games: number; play: number };

export default function PlayerPanel({
  region,
  row,
  onClose,
  onTarget,
}: {
  region: Region;
  row: RankRow;
  onClose: () => void;
  /** 이벤런 계산기에서 이 등수를 목표로 */
  onTarget: () => void;
}) {
  const isPlayer = row.r <= 100;
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    setData(null);
    setError(null);
    const file = `${isPlayer ? "player" : "border"}-${row.r}.json`;
    fetch(`${API_BASE}/api/ranking/${region}/${file}`, { cache: "no-cache" })
      .then(async (res) => {
        if (res.status === 404) throw new Error("아직 이 등수의 기록이 없어요. 이벤트 동안 기록이 쌓이면 보여 줘요.");
        if (!res.ok) throw new Error(`서버 응답 ${res.status}`);
        return (await res.json()) as Loaded;
      })
      .then((d) => !stop && setData(d))
      .catch((e: Error) => !stop && setError(e.message === "Failed to fetch" ? "서버에 연결하지 못했어요." : e.message));
    return () => {
      stop = true;
    };
  }, [region, row.r, isPlayer]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const p = data?.kind === "player" ? data : null;
  // 순위가 막 바뀌어 다른 사람 파일을 받았으면 알려 줌
  const mismatch = p !== null && p.n !== row.n;

  const hours = useMemo<Hour[]>(() => {
    if (!data) return [];
    return data.kind === "player"
      ? data.hours.map(([h, gain, games, play]) => ({ h, gain, games, play }))
      : data.hours.map(([h, gain]) => ({ h, gain, games: 0, play: 0 }));
  }, [data]);
  const days = useMemo(() => Array.from(new Set(hours.map((x) => dayKey(x.h)))).sort(), [hours]);
  const curDay = day && days.includes(day) ? day : days[days.length - 1] ?? null;

  const dayRows = useMemo(() => {
    if (!curDay) return [];
    const start = Date.parse(`${curDay}T00:00:00Z`) - KST;
    const byH = new Map(hours.map((x) => [x.h, x]));
    return Array.from({ length: 24 }, (_, i) => ({ i, v: byH.get(start + i * HOUR) ?? null }));
  }, [curDay, hours]);
  const daySum = dayRows.reduce(
    (a, r) => ({ gain: a.gain + (r.v?.gain ?? 0), games: a.games + (r.v?.games ?? 0), play: a.play + (r.v?.play ?? 0) }),
    { gain: 0, games: 0, play: 0 },
  );
  const dayMax = Math.max(1, ...dayRows.map((r) => r.v?.gain ?? 0));

  return (
    <div className="pp-backdrop" onClick={onClose}>
      <div className="pp-panel" role="dialog" aria-modal="true" aria-labelledby="pp-title" onClick={(e) => e.stopPropagation()}>
        <header className="pp-head">
          <div>
            <h2 id="pp-title">{isPlayer ? row.n || "(이름 없음)" : `${fmt(row.r)}위 보더`}</h2>
            <p>
              지금 {fmt(row.r)}위 · {fmt(row.s)}점
            </p>
            <button type="button" className="pp-target" onClick={onTarget}>
              이 등수까지 이벤런 계산하기 →
            </button>
          </div>
          <button type="button" className="pp-close" onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </header>

        {!data && !error && <p className="pp-msg">기록을 불러오는 중이에요…</p>}
        {error && <p className="pp-msg pp-error">{error}</p>}
        {mismatch && <p className="pp-msg">방금 순위가 바뀌어서, 지금 {fmt(row.r)}위인 {p?.n}의 기록을 보여 줘요.</p>}
        {data && data.chart.length < 2 && <p className="pp-msg">아직 기록이 충분하지 않아요. 이벤트 동안 기록이 쌓이면 보여 줘요.</p>}

        {data && data.chart.length >= 2 && (
          <>
            <div className="pp-stats">
              <div>
                <span>마지막 1시간</span>
                <strong>{data.h1 === null ? "—" : `+${short(data.h1)}`}</strong>
              </div>
              <div>
                <span>24시간</span>
                <strong>{data.h24 === null ? "—" : `+${short(data.h24)}`}</strong>
              </div>
              {p && (
                <>
                  <div>
                    <span>평균 시속</span>
                    <strong>{p.avgPerHour === null ? "—" : short(p.avgPerHour)}</strong>
                  </div>
                  <div>
                    <span>추정 판수</span>
                    <strong>{fmt(p.total.games)}판</strong>
                    <small>판당 보통 {short(p.typicalGain ?? p.perGame)}</small>
                  </div>
                </>
              )}
            </div>

            <ScoreChart points={data.chart} />
            <p className="pp-range">
              {kst(data.chart[0][0])} ~ {kst(data.updatedAt)} 기록
            </p>

            <div className="pp-days" role="tablist" aria-label="날짜">
              {days.map((d) => (
                <button key={d} type="button" role="tab" aria-selected={d === curDay} onClick={() => setDay(d)}>
                  {dayLabel(d)}
                </button>
              ))}
            </div>

            <div className="pp-summary">
              <div>
                <span>이날 늘어난 점수</span>
                <strong>+{fmt(daySum.gain)}</strong>
              </div>
              {p && (
                <div>
                  <span>이날 판수 · 플레이 시간</span>
                  <strong>{fmt(daySum.games)}판</strong>
                  {daySum.play > 0 && <small> · 약 {playText(daySum.play)}</small>}
                </div>
              )}
            </div>

            <ol className="pp-hours">
              {dayRows.map(({ i, v }) => (
                <li key={i} className={v?.gain ? "" : "pp-idle"}>
                  <span className="pp-h">{String(i).padStart(2, "0")}시</span>
                  <span className="pp-barwrap">
                    <span className="pp-bar" style={{ width: `${((v?.gain ?? 0) / dayMax) * 100}%` }} />
                  </span>
                  <span className="pp-gain">{v ? `+${fmt(v.gain)}` : "—"}</span>
                  {p && <span className="pp-games">{v?.games ? `${fmt(v.games)}판` : ""}</span>}
                </li>
              ))}
            </ol>

            <p className="pp-note">
              {p
                ? p.perGameSure && p.fineRatio >= 0.7
                  ? "판수는 약 3분 간격 기록에서 점수가 오른 횟수를 센 추정값이에요. 한 간격에 점수가 크게 오르면 2판으로 세는데, 라이브 보너스를 판마다 다르게 쓰면 실제보다 조금 많게 나올 수 있어요."
                  : "기록 간격이 길었던 구간이 있어서, 그 구간의 판수는 늘어난 점수를 판당 점수로 나눈 어림값이에요."
                : "보더는 그 등수 자리의 점수라서, 시간마다 그 자리 사람이 바뀔 수 있어요."}
              {p && " 이름이 같은 유저는 구분하지 못할 수 있어요."}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
