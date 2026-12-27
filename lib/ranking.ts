// 이벤트 랭킹판 (서버 전용).
// Sekai Viewer(api.sekai.best)가 공개하는 이벤트 순위(1~100위 + 보더)를 이벤트 중에는 3분마다, 그 밖에는 10분마다 받아,
// 화면에 보여 줄 형태(live.json)로 정리해 파일로 저장한다. 방문자 요청은 이 파일을 그대로 내보내므로
// 접속자가 많아도 서버가 다시 계산하지 않는다 (Nginx가 파일을 직접 내보내게 할 수도 있음).
// - 받은 순위가 새것이면 이벤트별 기록 파일(snaps-이벤트번호.jsonl)에 한 줄씩 쌓고,
//   유저별 판수·시간대별 점수(player-등수.json, border-등수.json)를 새로 만든다 (lib/rankingPlayers.ts).
// - Sekai Viewer가 보관하는 지난 기록은 30분 간격이지만, 진행 중 실시간 순위는 더 자주 바뀌어서
//   3분마다 받아 쌓으면 점수가 오른 횟수로 판수를 셀 수 있다.
import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { gzipSync } from "zlib";
import { getMasterFile } from "./recommend";
import { fetchWithRetry } from "./fetchRetry";
import { REGIONS } from "./region";
import { RankingTracker, type SnapRow } from "./rankingPlayers";
import type { Region } from "./region";

const SOURCE = (process.env.RANKING_SOURCE ?? "https://api.sekai.best").replace(/\/+$/, "");
/** 랭킹 파일을 저장하는 폴더 (Nginx가 직접 내보낼 때 이 폴더를 가리키면 됨) */
export const RANKING_DIR = process.env.RANKING_DIR ?? path.join(process.cwd(), ".ranking");
/** 확인 주기: 이벤트 진행 중 3분, 그 밖 10분 */
export const CHECK_MS = 10 * 60 * 1000;
export const FAST_CHECK_MS = 3 * 60 * 1000;
/** 정각 기준 몇 초 뒤에 확인할지 */
const CHECK_OFFSET_MS = 20 * 1000;
/** 시간당 증가량 계산에 쓰는 과거 기록 (이보다 오래된 건 메모리에 두지 않음) */
const KEEP_MS = 3 * 60 * 60 * 1000;
/** 수집할 서버 (환경 변수 RANKING_REGIONS=kr 처럼 줄일 수 있음, 기본은 한국·일본) */
const ENABLED_REGIONS: Region[] = (process.env.RANKING_REGIONS ?? "kr,jp")
  .split(",")
  .map((x) => x.trim())
  .filter((x): x is Region => x === "kr" || x === "jp");

// ---------- 타입 ----------
interface RawRanking {
  eventId: number;
  timestamp: string;
  rank: number;
  score: string | number;
  userName?: string;
  userCard?: { cardId: number; level?: number; masterRank?: number; specialTrainingStatus?: string; defaultImage?: string };
  userProfile?: { word?: string };
}

/** 화면에 보내는 한 줄 */
export interface RankRow {
  /** 등수 */
  r: number;
  /** 점수 */
  s: number;
  /** 이름 (게임 글자 색 태그 제거) */
  n: string;
  /** 한마디 */
  w: string;
  /** 대표 카드: 썸네일 파일 이름, 마스터 랭크, 레벨 */
  c: { id: number; img: string | null; mr: number; lv: number } | null;
  /** 약 1시간 전보다 늘어난 점수 (1~100위는 같은 이름의 플레이어 기준, 보더는 같은 등수 기준). 비교할 기록이 없으면 null */
  h: number | null;
  /** 바로 전 기록보다 늘어난 점수 */
  d: number | null;
  /** 약 1시간 전 등수 (1~100위만, 그때 100위 밖이었으면 null) */
  pr: number | null;
}

export interface RankingLive {
  region: Region;
  eventId: number | null;
  eventName: string;
  eventType: string;
  startAt: number;
  aggregateAt: number;
  /** 지금 보여 주는 순위가 기록된 시각 (Sekai Viewer 기준) */
  updatedAt: number | null;
  /** 바로 전 기록 시각 */
  prevAt: number | null;
  /** 시간당 증가량 비교에 쓴 기록 시각 */
  hourAt: number | null;
  /** 우리 서버가 마지막으로 확인한 시각 */
  checkedAt: number;
  /** 다음 확인 예정 시각 (화면은 이때 다시 받으면 됨) */
  nextCheckAt: number;
  /** 마지막 확인이 실패했으면 이유 */
  error: string | null;
  rows: RankRow[];
}

interface Snap {
  t: number;
  /** [등수, 점수, 이름] */
  rows: SnapRow[];
}

interface OutFile {
  body: Buffer;
  gz: Buffer;
  etag: string;
}

interface RegionState {
  eventId: number | null;
  /** 최근 몇 시간 기록 (live.json의 증가량 계산용) */
  snaps: Snap[];
  /** 이번 이벤트 전체 기록을 이어 붙인 유저별 기록 */
  tracker: RankingTracker;
  live: RankingLive | null;
  /** 내보낼 파일들 (live.json, player-N.json, border-N.json) */
  files: Map<string, OutFile>;
}

/** 내보내는 파일 이름: live.json, player-1.json ~ player-100.json, border-200.json 등 */
export function isRankingFile(x: string) {
  return x === "live.json" || /^(player|border)-[1-9][0-9]{0,6}\.json$/.test(x);
}

declare global {
  // eslint-disable-next-line no-var
  var __sekaiRanking: { timer?: ReturnType<typeof setTimeout>; state: Partial<Record<Region, RegionState>> } | undefined;
}
const G = (globalThis.__sekaiRanking ??= { state: {} });

// ---------- 도움 함수 ----------
/** 게임 글자 꾸밈 태그(<#ff0>, <size=5e> 등)를 지우고 앞뒤 공백 정리 */
export function cleanText(s: string | undefined | null) {
  return (s ?? "").replace(/<\/?[#a-z=0-9]*>/gi, "").trim();
}

/** 다음 확인 시각: (이벤트 중 3분 / 그 밖 10분) 단위 정각 + 20초 */
export function nextCheckTime(now = Date.now(), fast = false) {
  const step = fast ? FAST_CHECK_MS : CHECK_MS;
  return Math.floor((now - CHECK_OFFSET_MS) / step) * step + step + CHECK_OFFSET_MS;
}

/** 이벤트 진행 중(집계 후 15분까지 포함)이면 빠르게 확인 */
function isLive(info: { startAt: number; aggregateAt: number } | null | undefined, now = Date.now()) {
  return Boolean(info && info.startAt > 0 && info.startAt <= now && now <= info.aggregateAt + 15 * 60 * 1000);
}

function regionDir(region: Region) {
  return path.join(RANKING_DIR, region);
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { "User-Agent": "sekai-deck-maker ranking (https://sekaik.github.io/sekai-deck)", Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Sekai Viewer 응답 ${res.status}`);
  return (await res.json()) as T;
}

/** Sekai Viewer에서 지금 순위 받기 */
export async function fetchLive(region: Region): Promise<RawRanking[]> {
  const data = await fetchJson<{ status?: string; data?: { eventRankings?: RawRanking[] } }>(`${SOURCE}/event/live?region=${region}`);
  const rows = data.data?.eventRankings;
  if (!Array.isArray(rows)) throw new Error("Sekai Viewer 응답 형식이 바뀌었어요");
  return rows;
}

// ---------- 기록 ----------
async function loadSnaps(region: Region, eventId: number): Promise<Snap[]> {
  try {
    const text = await fs.readFile(path.join(regionDir(region), `snaps-${eventId}.jsonl`), "utf8");
    const all = text
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Snap);
    // 마지막 기록에서 몇 시간 안쪽만 (서버가 꺼져 있던 사이 이벤트가 끝났어도 마지막 비교는 할 수 있게)
    const last = all.length ? all[all.length - 1].t : 0;
    return all.filter((s) => s.t >= last - KEEP_MS);
  } catch {
    return [];
  }
}

async function appendSnap(region: Region, eventId: number, snap: Snap) {
  await fs.mkdir(regionDir(region), { recursive: true });
  await fs.appendFile(path.join(regionDir(region), `snaps-${eventId}.jsonl`), JSON.stringify(snap) + "\n");
}

/** target 시각 이전(같거나 이른) 기록 중 가장 늦은 것. 너무 오래된 것(2시간 넘게 차이)은 쓰지 않음 */
function snapBefore(snaps: Snap[], target: number, maxGap = 2 * 60 * 60 * 1000): Snap | null {
  let best: Snap | null = null;
  for (const s of snaps) if (s.t <= target && (!best || s.t > best.t)) best = s;
  return best && target - best.t <= maxGap ? best : null;
}

/** 이전 기록에서 같은 플레이어 찾기 (이름이 같은 사람이 여럿이면 지금 점수보다 낮으면서 가장 가까운 사람) */
function findPlayer(old: Snap, name: string, score: number): [number, number, string] | null {
  let best: [number, number, string] | null = null;
  for (const row of old.rows) {
    if (row[0] > 100 || row[2] !== name || row[1] > score) continue;
    if (!best || row[1] > best[1]) best = row;
  }
  return best;
}

function gain(old: Snap | null, r: number, s: number, n: string): { delta: number | null; rank: number | null } {
  if (!old) return { delta: null, rank: null };
  if (r <= 100) {
    const p = findPlayer(old, n, s);
    return p ? { delta: s - p[1], rank: p[0] } : { delta: null, rank: null };
  }
  const same = old.rows.find((x) => x[0] === r);
  return { delta: same ? s - same[1] : null, rank: null };
}

// ---------- 정리 ----------
interface RawCard {
  id: number;
  assetbundleName: string;
}
interface RawEvent {
  id: number;
  name: string;
  eventType: string;
  startAt: number;
  aggregateAt: number;
}

async function eventInfo(region: Region, eventId: number) {
  const events = await getMasterFile<RawEvent>("events", region).catch(() => [] as RawEvent[]);
  const ev = events.find((e) => e.id === eventId);
  // 일본 서버도 한국판에 있는 이벤트는 한국어 이름으로
  const koName =
    region === "kr" ? null : (await getMasterFile<RawEvent>("events", "kr").catch(() => [] as RawEvent[])).find((e) => e.id === eventId)?.name;
  return {
    eventName: koName ?? ev?.name ?? `이벤트 ${eventId}`,
    eventType: ev?.eventType ?? "",
    startAt: ev?.startAt ?? 0,
    aggregateAt: ev?.aggregateAt ?? 0,
  };
}

// 카드 번호 → 썸네일 이름.
// 일본판 cards.json은 수십 MB라, 공용 메모리 캐시(getMasterFile)를 거치지 않고 직접 한 번 받아
// 번호→이름만 남긴 작은 표를 파일(.ranking/지역/card-assets.json)로 저장해 두고 쓴다.
// 다시 받는 건 표에 없는 카드가 나왔을 때뿐이고, 그것도 6시간에 한 번까지.
const imageCache: Partial<Record<Region, { at: number; map: Map<number, string> }>> = {};
const REFETCH_MS = 6 * 60 * 60 * 1000;
async function cardImages(region: Region, need: number[]) {
  let hit = imageCache[region];
  if (!hit) {
    // 서버를 켠 직후: 저장해 둔 표부터 읽음
    try {
      const file = path.join(regionDir(region), "card-assets.json");
      const saved = JSON.parse(await fs.readFile(file, "utf8")) as { at: number; cards: Record<string, string> };
      hit = imageCache[region] = { at: saved.at, map: new Map(Object.entries(saved.cards).map(([k, v]) => [Number(k), v])) };
    } catch {
      // 없으면 아래에서 받음
    }
  }
  const missing = !hit || need.some((id) => !hit!.map.has(id));
  if (hit && (!missing || Date.now() - hit.at < REFETCH_MS)) return hit.map;
  try {
    const res = await fetchWithRetry(`${REGIONS[region].masterBase}/cards.json`, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const cards = (await res.json()) as RawCard[];
    const map = new Map(cards.map((c) => [c.id, c.assetbundleName]));
    imageCache[region] = { at: Date.now(), map };
    await fs.mkdir(regionDir(region), { recursive: true });
    await fs.writeFile(
      path.join(regionDir(region), "card-assets.json"),
      JSON.stringify({ at: Date.now(), cards: Object.fromEntries(map) }),
    );
    return map;
  } catch {
    if (hit) hit.at = Date.now(); // 실패해도 6시간 동안은 다시 시도하지 않음
    return hit?.map ?? new Map<number, string>();
  }
}

/** 받은 순위 + 기록 → 화면용 데이터 */
export async function buildLive(region: Region, raw: RawRanking[], snaps: Snap[], checkedAt: number): Promise<RankingLive> {
  const rows = raw
    .map((x) => ({ ...x, scoreNum: Number(x.score) }))
    .filter((x) => Number.isFinite(x.scoreNum) && x.rank > 0)
    .sort((a, b) => a.rank - b.rank);
  const eventId = rows[0]?.eventId ?? null;
  const updatedAt = rows[0] ? Date.parse(rows[0].timestamp) : null;
  const info = eventId ? await eventInfo(region, eventId) : { eventName: "", eventType: "", startAt: 0, aggregateAt: 0 };
  const images = await cardImages(
    region,
    rows.flatMap((x) => (x.userCard ? [x.userCard.cardId] : [])),
  );

  const older = snaps.filter((s) => updatedAt === null || s.t < updatedAt);
  const prev = older.length ? older[older.length - 1] : null;
  const hour = updatedAt ? snapBefore(older, updatedAt - 55 * 60 * 1000) : null;

  return {
    region,
    eventId,
    ...info,
    updatedAt,
    prevAt: prev?.t ?? null,
    hourAt: hour?.t ?? null,
    checkedAt,
    nextCheckAt: nextCheckTime(checkedAt, isLive(info, checkedAt)),
    error: null,
    rows: rows.map((x) => {
      const n = cleanText(x.userName);
      const h = gain(hour, x.rank, x.scoreNum, n);
      const d = gain(prev, x.rank, x.scoreNum, n);
      const card = x.userCard;
      const asset = card ? images.get(card.cardId) : undefined;
      const trained = card?.specialTrainingStatus === "done" && card?.defaultImage === "special_training";
      return {
        r: x.rank,
        s: x.scoreNum,
        n,
        w: cleanText(x.userProfile?.word),
        c: card
          ? {
              id: card.cardId,
              img: asset ? `${asset}_${trained ? "after_training" : "normal"}.webp` : null,
              mr: card.masterRank ?? 0,
              lv: card.level ?? 0,
            }
          : null,
        h: h.delta,
        d: d.delta,
        pr: h.rank,
      };
    }),
  };
}

/** 파일 하나 내보내기 준비: 메모리에 두고, Nginx가 직접 내보낼 수 있게 파일로도 저장 (.gz는 gzip_static용) */
async function writeOut(region: Region, st: RegionState, name: string, data: unknown, etag: string) {
  const body = Buffer.from(JSON.stringify(data));
  const gz = gzipSync(body);
  st.files.set(name, { body, gz, etag });
  const dir = regionDir(region);
  await fs.mkdir(dir, { recursive: true });
  // 임시 파일에 쓰고 바꿔치기 (읽는 도중 반쯤 쓴 파일을 보지 않게)
  await fs.writeFile(path.join(dir, `${name}.tmp`), body);
  await fs.writeFile(path.join(dir, `${name}.gz.tmp`), gz);
  await fs.rename(path.join(dir, `${name}.tmp`), path.join(dir, name));
  await fs.rename(path.join(dir, `${name}.gz.tmp`), path.join(dir, `${name}.gz`));
}

async function publish(region: Region, st: RegionState, live: RankingLive) {
  st.live = live;
  await writeOut(region, st, "live.json", live, `"${live.eventId ?? 0}-${live.updatedAt ?? 0}-${live.checkedAt}"`);
}

/** 이벤트 전체 기록을 파일에서 읽기 */
async function loadAllSnaps(region: Region, eventId: number): Promise<Snap[]> {
  try {
    const text = await fs.readFile(path.join(regionDir(region), `snaps-${eventId}.jsonl`), "utf8");
    return text
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Snap)
      .sort((a, b) => a.t - b.t);
  } catch {
    return [];
  }
}

/** 유저별·보더별 파일 다시 만들기 */
async function publishPlayers(region: Region, st: RegionState) {
  const tag = `${st.eventId ?? 0}-${st.tracker.lastT}`;
  for (const r of st.tracker.currentRanks()) {
    const f = st.tracker.player(r);
    if (f) await writeOut(region, st, `player-${r}.json`, f, `"p${r}-${tag}"`);
  }
  for (const r of st.tracker.borderRanks()) {
    const f = st.tracker.border(r);
    if (f) await writeOut(region, st, `border-${r}.json`, f, `"b${r}-${tag}"`);
  }
}

function stateOf(region: Region): RegionState {
  return (G.state[region] ??= { eventId: null, snaps: [], tracker: new RankingTracker(), live: null, files: new Map() });
}

/** 한 지역 확인: 새 순위가 있으면 기록에 쌓고, live.json을 새로 만든다 */
export async function checkRegion(region: Region, fetcher: (r: Region) => Promise<RawRanking[]> = fetchLive) {
  const st = stateOf(region);
  const checkedAt = Date.now();
  try {
    const raw = await fetcher(region);
    const eventId = raw[0]?.eventId ?? null;
    let rebuilt = false;
    if (eventId !== null && eventId !== st.eventId) {
      st.eventId = eventId;
      st.snaps = await loadSnaps(region, eventId);
      // 이 이벤트의 기록을 처음부터 다시 이어 붙임 (서버를 다시 켰거나 이벤트가 바뀜)
      st.tracker = new RankingTracker();
      for (const sn of await loadAllSnaps(region, eventId)) st.tracker.add(sn.t, sn.rows);
      rebuilt = true;
    }
    const t = raw[0] ? Date.parse(raw[0].timestamp) : NaN;
    const live = await buildLive(region, raw, st.snaps, checkedAt);
    // 새 기록이면 쌓기 (같은 시각 기록은 한 번만)
    if (eventId !== null && Number.isFinite(t) && !st.snaps.some((s) => s.t === t)) {
      const snap: Snap = { t, rows: live.rows.map((r) => [r.r, r.s, r.n]) };
      st.snaps.push(snap);
      const cut = t - KEEP_MS;
      st.snaps = st.snaps.filter((s) => s.t >= cut);
      await appendSnap(region, eventId, snap);
      st.tracker.add(snap.t, snap.rows);
      await publishPlayers(region, st);
    } else if (rebuilt) {
      await publishPlayers(region, st);
    }
    await publish(region, st, live);
    return live;
  } catch (e) {
    const msg = (e as Error).message || "알 수 없는 오류";
    console.error(`[랭킹] ${region} 확인 실패: ${msg}`);
    // 이전 순위는 그대로 두고 실패 표시만
    const base: RankingLive = st.live ?? {
      region,
      eventId: null,
      eventName: "",
      eventType: "",
      startAt: 0,
      aggregateAt: 0,
      updatedAt: null,
      prevAt: null,
      hourAt: null,
      checkedAt,
      nextCheckAt: 0,
      error: null,
      rows: [],
    };
    const live = { ...base, checkedAt, nextCheckAt: nextCheckTime(checkedAt, isLive(base, checkedAt)), error: msg };
    await publish(region, st, live).catch(() => undefined);
    return live;
  }
}

/** 화면 요청에 내보낼 데이터. 아직 한 번도 확인 전이면 저장된 파일을 읽음 */
/** 화면 요청에 내보낼 파일. 아직 만들기 전이면 저장된 파일을 읽음 */
export async function rankingFile(region: Region, name: string): Promise<OutFile | null> {
  if (!isRankingFile(name)) return null;
  const st = stateOf(region);
  const hit = st.files.get(name);
  if (hit) return hit;
  try {
    const file = path.join(regionDir(region), name);
    const [body, stat] = await Promise.all([fs.readFile(file), fs.stat(file)]);
    return { body, gz: gzipSync(body), etag: `"f${stat.mtimeMs}"` };
  } catch {
    return null;
  }
}

export function isRankingRegion(x: string): x is Region {
  return (ENABLED_REGIONS as string[]).includes(x);
}

/** 서버가 켜질 때 한 번: 바로 확인하고, 그 뒤 10분마다 확인 */
export function startRankingCollector() {
  // 빌드 중에는 돌리지 않음 (타이머가 빌드를 붙잡지 않게)
  if (G.timer || process.env.RANKING_DISABLED === "1" || process.env.NEXT_PHASE === "phase-production-build") return;
  const run = async () => {
    for (const r of ENABLED_REGIONS) {
      const live = await checkRegion(r);
      if (!live.error) {
        const at = live.updatedAt ? new Date(live.updatedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "-";
        console.log(`[랭킹] ${r} 이벤트 ${live.eventId ?? "-"} · ${live.rows.length}줄 · 기록 시각 ${at}`);
      }
    }
  };
  // 어느 서버든 이벤트 진행 중이면 3분마다, 아니면 10분마다
  const fast = () => ENABLED_REGIONS.some((r) => isLive(G.state[r]?.live));
  const schedule = () => {
    G.timer = setTimeout(async () => {
      await run().catch((e) => console.error("[랭킹] 확인 중 오류", e));
      schedule();
    }, Math.max(1000, nextCheckTime(Date.now(), fast()) - Date.now()));
  };
  // 서버가 켜지자마자 화면 요청과 겹치지 않게 30초 뒤에 첫 확인
  G.timer = setTimeout(async () => {
    await run().catch((e) => console.error("[랭킹] 첫 확인 실패", e));
    schedule();
  }, 30 * 1000);
}

/** 관리자 화면용: 지역별 수집 상태 */
export function rankingStatus() {
  return {
    enabled: process.env.RANKING_DISABLED !== "1",
    running: Boolean(G.timer),
    regions: ENABLED_REGIONS.map((region) => {
      const st = G.state[region];
      const live = st?.live ?? null;
      return {
        region,
        eventId: live?.eventId ?? null,
        eventName: live?.eventName ?? "",
        startAt: live?.startAt ?? 0,
        aggregateAt: live?.aggregateAt ?? 0,
        live: isLive(live),
        checkedAt: live?.checkedAt ?? null,
        updatedAt: live?.updatedAt ?? null,
        nextCheckAt: live?.nextCheckAt ?? null,
        error: live?.error ?? null,
        rows: live?.rows.length ?? 0,
        snaps: st?.snaps.length ?? 0,
        files: st?.files.size ?? 0,
      };
    }),
  };
}

/** 관리자 화면용: 순위 원본(Sekai Viewer) 주소 */
export const RANKING_SOURCE = SOURCE;
