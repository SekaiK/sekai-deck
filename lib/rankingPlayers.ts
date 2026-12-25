// 랭킹판 유저별 기록: 받은 순위 기록을 이어 붙여 유저마다 점수 흐름을 만들고,
// 시간대별 늘어난 점수·판수·플레이 시간을 계산한다 (lib/ranking.ts가 새 기록마다 부름).
//
// 판수 세는 방법
// - 기록 간격이 짧으면(이벤트 중 약 3분) 그 사이에 점수가 오른 횟수를 판으로 센다.
//   한 간격에 두 판이 들어갈 수 있어서 "1판 점수"로 나눠 반올림하되(최소 1판),
//   한 판은 아무리 빨라도 약 100초(짧은 곡 + 대기)가 걸리므로 간격 길이로 최대 판수를 제한한다.
//   (라이브 보너스를 안 쓴 판은 점수가 수십 분의 1이라 1판 점수만으로 나누면 판수가 터무니없이 커짐)
// - 1판 점수는 짧은 간격 증가량의 아래쪽 30% 지점 값으로 정한다.
// - 간격이 길면(30분 등) 늘어난 점수 ÷ 1판 점수로 어림한다. 짧은 간격 기록이 부족하면
//   가장 많이 늘어난 1시간에 28판(약 2분에 1판)을 했다고 보고 1판 점수를 정한다.
// - 유저는 이름으로 이어 붙인다. 이름이 같은 사람은 직전 점수를 넘지 않는 사람 중 가장 가까운 사람으로 본다.

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
/** 이 간격 이하면 "짧은 간격"으로 보고 판수를 직접 셈 */
const FINE_GAP = 6.5 * MIN;
/** 이보다 오래 안 보인 유저는 다른 사람으로 봄 */
const TRACK_EXPIRE = 36 * HOUR;
/** 짧은 간격 기록이 부족할 때 1판 점수를 정하는 기준: 가장 많이 늘어난 1시간에 이만큼 */
const FULL_SPEED_GAMES = 28;
/** 짧은 간격 기록에서 1판 점수를 정하는 위치 (아래쪽 30%: 두 판이 겹친 간격의 영향을 덜 받게) */
const PER_GAME_QUANTILE = 0.3;
/** 한 판에 걸리는 가장 짧은 시간: 한국 서버에서 쉬지 않고 돌아도 시간당 30~31판이 최대 (약 116초) */
const MIN_GAME_MS = 116 * 1000;
/** 간격 길이로 본 최대 판수: 간격 안에 끝날 수 있는 판 수 */
const maxGames = (gapMs: number) => Math.floor(gapMs / MIN_GAME_MS) + 1;
const KST = 9 * HOUR;

export type SnapRow = [rank: number, score: number, name: string];

interface Track {
  n: string;
  /** [시각, 점수, 등수] 반복 */
  pts: number[];
  lastT: number;
  lastS: number;
}

/** 유저 창에 보내는 파일 (player-등수.json) */
export interface PlayerFile {
  kind: "player";
  r: number;
  n: string;
  updatedAt: number;
  /** 1판 점수 (판수 세는 기준, 자동 추정) */
  perGame: number;
  /** 화면에 보여 줄 보통 1판 점수 (짧은 간격 증가량의 중앙값) */
  typicalGain: number;
  /** 1판 점수를 짧은 간격 기록으로 정했으면 true, 어림이면 false */
  perGameSure: boolean;
  /** 짧은 간격 기록 비율 (0~1). 낮으면 판수가 어림값 */
  fineRatio: number;
  total: { gain: number; games: number; playMin: number };
  /** 최근 1시간·24시간 늘어난 점수, 기록 전체 시간당 평균 */
  h1: number | null;
  h24: number | null;
  avgPerHour: number | null;
  /** 점수 그래프용 [시각, 점수] (30분에 한 점) */
  chart: [number, number][];
  /** 한국 시간 1시간 칸: [칸 시작 시각, 늘어난 점수, 판수, 플레이 분] (기록이 있는 칸만) */
  hours: [number, number, number, number][];
}

/** 보더 창 파일 (border-등수.json) */
export interface BorderFile {
  kind: "border";
  r: number;
  updatedAt: number;
  h1: number | null;
  h24: number | null;
  chart: [number, number][];
  /** [칸 시작 시각, 늘어난 점수] */
  hours: [number, number][];
}

const hourStartOf = (t: number) => Math.floor((t + KST) / HOUR) * HOUR - KST;

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))];
}

/** [시각, 점수] 목록에서 30분에 한 점만 남김 (마지막 점은 꼭 남김) */
function thin(points: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let bucket = -1;
  for (const p of points) {
    const b = Math.floor(p[0] / (30 * MIN));
    if (b === bucket) out[out.length - 1] = p;
    else out.push(p);
    bucket = b;
  }
  return out;
}

/** now 기준 span 전 점수와 비교한 증가 (그 시각 이전 마지막 기록, 15분 넘게 벗어나면 null) */
function gainSince(points: [number, number][], span: number): number | null {
  if (points.length < 2) return null;
  const [tLast, sLast] = points[points.length - 1];
  const target = tLast - span;
  let base: [number, number] | null = null;
  for (const p of points) if (p[0] <= target) base = p;
  if (!base || target - base[0] > 15 * MIN) return null;
  return sLast - base[1];
}

/** 시간 칸에 값 나눠 담기: 간격이 짧으면 끝 시각의 칸에, 길면 걸친 시간만큼 나눠서 */
function spread(t0: number, t1: number, add: (hour: number, part: number) => void) {
  if (t1 - t0 <= FINE_GAP) return add(hourStartOf(t1 - 1), 1);
  let a = t0;
  while (a < t1) {
    const h = hourStartOf(a);
    const b = Math.min(t1, h + HOUR);
    add(h, (b - a) / (t1 - t0));
    a = b;
  }
}

export class RankingTracker {
  private tracks: Track[] = [];
  private byName = new Map<string, Track[]>();
  private borders = new Map<number, number[]>();
  /** 마지막 기록의 등수 → 유저 */
  private current = new Map<number, Track>();
  lastT = 0;

  /** 새 기록 하나 추가 (시각 순서대로) */
  add(t: number, rows: SnapRow[]) {
    if (t <= this.lastT) return;
    this.lastT = t;
    this.current = new Map();
    const top = rows.filter((x) => x[0] <= 100).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    for (const [r, s, n] of top) {
      // 이름이 비어 있는 유저는 여러 명이 섞이므로 기록을 이어 붙이지 않음
      if (!n.trim()) continue;
      const list = this.byName.get(n) ?? [];
      let best: Track | null = null;
      for (const tr of list) {
        if (tr.lastT >= t || tr.lastS > s || t - tr.lastT > TRACK_EXPIRE) continue;
        if (!best || tr.lastS > best.lastS) best = tr;
      }
      if (!best) {
        best = { n, pts: [], lastT: 0, lastS: 0 };
        this.tracks.push(best);
        list.push(best);
        this.byName.set(n, list);
      }
      best.pts.push(t, s, r);
      best.lastT = t;
      best.lastS = s;
      this.current.set(r, best);
    }
    for (const [r, s] of rows) {
      if (r <= 100) continue;
      const arr = this.borders.get(r) ?? [];
      arr.push(t, s);
      this.borders.set(r, arr);
    }
  }

  currentRanks() {
    return Array.from(this.current.keys()).sort((a, b) => a - b);
  }
  borderRanks() {
    return Array.from(this.borders.keys()).sort((a, b) => a - b);
  }

  /** 지금 r위 유저의 기록 요약 */
  player(r: number): PlayerFile | null {
    const tr = this.current.get(r);
    if (!tr) return null;
    const pts: [number, number][] = [];
    for (let i = 0; i < tr.pts.length; i += 3) pts.push([tr.pts[i], tr.pts[i + 1]]);

    // 1판 점수
    const fineDeltas: number[] = [];
    let fineIntervals = 0;
    let gainIntervals = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i][1] - pts[i - 1][1];
      if (d <= 0) continue;
      gainIntervals++;
      if (pts[i][0] - pts[i - 1][0] <= FINE_GAP) {
        fineIntervals++;
        fineDeltas.push(d);
      }
    }
    fineDeltas.sort((a, b) => a - b);
    let perGame = 0;
    let perGameSure = false;
    if (fineDeltas.length >= 8) {
      perGame = quantile(fineDeltas, PER_GAME_QUANTILE);
      perGameSure = true;
    } else {
      // 시간당 가장 많이 늘어난 점수 ÷ 28판
      const hourly = new Map<number, number>();
      for (let i = 1; i < pts.length; i++) {
        const d = pts[i][1] - pts[i - 1][1];
        if (d > 0) spread(pts[i - 1][0], pts[i][0], (h, part) => hourly.set(h, (hourly.get(h) ?? 0) + d * part));
      }
      const best = Math.max(0, ...Array.from(hourly.values()));
      perGame = best > 0 ? Math.max(100, Math.round(best / FULL_SPEED_GAMES / 100) * 100) : 0;
    }
    // 1판에 걸리는 시간 (짧은 간격 기록에서, 없으면 2.5분)
    const minPerGame = 2.5;
    // 라이브 보너스를 쓴 판은 안 쓴 판보다 점수가 수십 배라서, 기준 점수를 둘로 나눔:
    // 작은 판(보너스 없음) 기준 = 아래쪽 30%, 큰 판(보너스 사용) 기준 = 작은 판의 5배 넘는 증가량들의 아래쪽 30%
    const bigDeltas = fineDeltas.filter((d) => d > perGame * 5);
    const bigRef = perGameSure && bigDeltas.length >= 5 ? quantile(bigDeltas, PER_GAME_QUANTILE) : 0;
    /** 짧은 간격 하나의 판수: 그 증가량이 속한 쪽 기준 점수의 몇 배인지 (점수 흔들림을 감안해 0.9배 기준, 최소 1판, 최대는 간격 길이로) */
    const fineGames = (d: number, cap: number) => {
      const ref = bigRef > 0 && d > perGame * 5 ? bigRef : perGame;
      return Math.min(cap, Math.max(1, ref > 0 ? Math.floor(d / (ref * 0.9)) : 1));
    };

    // 시간 칸별 합계
    const hours = new Map<number, [number, number, number]>();
    const put = (h: number, g: number, games: number, play: number) => {
      const cur = hours.get(h) ?? [0, 0, 0];
      cur[0] += g;
      cur[1] += games;
      cur[2] += play;
      hours.set(h, cur);
    };
    let totalGames = 0;
    let totalPlay = 0;
    for (let i = 1; i < pts.length; i++) {
      const [t0, s0] = pts[i - 1];
      const [t1, s1] = pts[i];
      const d = s1 - s0;
      if (d <= 0) continue;
      const fine = t1 - t0 <= FINE_GAP;
      const cap = maxGames(t1 - t0);
      const games = fine ? fineGames(d, cap) : perGame > 0 ? Math.min(cap, d / (bigRef > 0 && d / perGame > (t1 - t0) / MIN_GAME_MS * 5 ? bigRef : perGame)) : 0;
      const play = fine ? Math.min((t1 - t0) / MIN, games * minPerGame + 1) : games * minPerGame;
      totalGames += games;
      totalPlay += play;
      spread(t0, t1, (h, part) => put(h, d * part, games * part, play * part));
    }

    const first = pts[0];
    const last = pts[pts.length - 1];
    const spanH = (last[0] - first[0]) / HOUR;
    return {
      kind: "player",
      r,
      n: tr.n,
      updatedAt: last[0],
      perGame: Math.round(perGame),
      typicalGain: Math.round(fineDeltas.length >= 8 ? quantile(fineDeltas, 0.5) : perGame),
      perGameSure,
      fineRatio: gainIntervals ? fineIntervals / gainIntervals : 0,
      total: { gain: last[1] - first[1], games: Math.round(totalGames), playMin: Math.round(totalPlay) },
      h1: gainSince(pts, HOUR),
      h24: gainSince(pts, 24 * HOUR),
      avgPerHour: spanH >= 1 ? Math.round((last[1] - first[1]) / spanH) : null,
      chart: thin(pts),
      hours: Array.from(hours.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([h, [g, games, play]]) => [h, Math.round(g), Math.round(games), Math.round(play)]),
    };
  }

  /** r위 보더의 기록 요약 */
  border(r: number): BorderFile | null {
    const flat = this.borders.get(r);
    if (!flat) return null;
    const pts: [number, number][] = [];
    for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
    const hours = new Map<number, number>();
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i][1] - pts[i - 1][1];
      if (d > 0) spread(pts[i - 1][0], pts[i][0], (h, part) => hours.set(h, (hours.get(h) ?? 0) + d * part));
    }
    return {
      kind: "border",
      r,
      updatedAt: pts[pts.length - 1]?.[0] ?? 0,
      h1: gainSince(pts, HOUR),
      h24: gainSince(pts, 24 * HOUR),
      chart: thin(pts),
      hours: Array.from(hours.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([h, g]) => [h, Math.round(g)]),
    };
  }
}
