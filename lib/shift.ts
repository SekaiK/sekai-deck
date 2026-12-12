// 시프트 짜기: 러너(1번 자리, 내 덱)가 진행하는 시간마다 헬퍼 4명을 누구로 채울지 정한다. (브라우저에서만 계산, 서버 안 씀)
// 계산하는 시간 칸은 러너가 진행할 수 있는 시간뿐이다 (그 밖의 시간은 넘겨주지 않음).
//
// 점수: 멀티 라이브에서 러너가 받는 점수는 5명의 실효 스킬 평균(1~5번째 스킬)과 앵콜(6번째 스킬)에 따라 달라진다.
//   - 1~5번째 스킬: 러너 + 헬퍼 4명 실효 스킬의 평균. 빈자리는 0으로 본다.
//   - 앵콜: 그 시간에 "항상 앵콜" 헬퍼가 있으면 그 사람의 앵콜 실스업(여럿이면 가장 높은 값), 없으면 러너의 앵콜 실스업.
//     항상 앵콜 헬퍼는 앵콜용 덱으로 들어오므로 1~5번째 스킬에도 앵콜 실스업을 쓴다.
//   - "앵콜 가능"만 체크한 헬퍼는 일반 실스업으로만 배치한다. 앵콜을 할지는 시프트를 짠 뒤에 표의
//     "앵콜하면 좋은 최소 실스업"(encoreThreshold)을 보고 정한다.
//   - 헬퍼 종합력은 알 수 없어서 러너 종합력과 같다고 본다 (헬퍼 구성이 바뀌어도 같은 값이라 비교에는 영향 없음).
// 목표:
//   1) 각자 적은 목표 시간을 맞춘다 (가장 중요).
//   2) 빈자리를 줄이고 점수가 높아지게 배치한다.
//   3) 같은 사람이 이어서 들어가도록 한다 (들어갔다 나갔다 하는 횟수를 줄임).
// 방법: 시간 순서대로 한 칸씩 채우는 처음 배치를 만든 뒤, 한 사람을 다른 사람으로 바꾸는 것을 1~여러 시간 묶음으로
//       시도해 위 목표가 나아지는 동안 계속 바꾼다.
import { LiveCalculator, LiveType, type DeckDetail } from "sekai-calculator";
import { FALLBACK_META } from "./recommendCore";

export const TEAM_SIZE = 4;

export interface ShiftPerson {
  id: string;
  name: string;
  /** 이벤트 전체 목표 시간. null이면 "시간 없음"(정한 시간 없이 빈자리를 채움) */
  target: number | null;
  /** 실효 스킬(%) */
  skill: number;
  /** 앵콜 가능 (앵콜용 덱이 있음) */
  encore: boolean;
  /** 앵콜용 덱의 실스업(%). 없으면 skill */
  encoreSkill?: number | null;
  /** 모든 시간 앵콜: 들어가는 시간마다 앵콜용 덱으로 앵콜을 함 */
  alwaysEncore?: boolean;
  /** 날짜(YYYY-MM-DD, 이벤트 서버 시간) → 같이 편성될 수 있는 시(0~23) */
  avail: Record<string, number[]>;
}

export interface ShiftSlot {
  /** 시작 시각(ms) */
  t: number;
  /** 날짜 YYYY-MM-DD (UTC+9) */
  day: string;
  /** 시 0~23 (UTC+9) */
  hour: number;
}

export interface ShiftInput {
  slots: ShiftSlot[];
  people: ShiftPerson[];
  /** 러너(내 덱). encoreSkill은 앵콜을 러너가 할 때의 실스업 (없으면 skill) */
  me: { power: number; skill: number; encoreSkill?: number | null };
  /** 한 사람이 하루에 들어갈 수 있는 최대 시간 (null이면 제한 없음) */
  maxPerDay: number | null;
  /** 계산 시간 상한 (ms) */
  timeLimitMs?: number;
  /** 고정한 시간: 그 시간 칸은 이 4자리 그대로 두고 바꾸지 않음 (가능 시간·하루 최대와 상관없이 그대로) */
  fixed?: { t: number; seats: (string | null)[] }[];
}

export interface ShiftResult {
  /** 시간 칸마다 4자리에 들어간 사람 id (빈자리는 null). 이어서 들어간 사람은 같은 자리에 둠 */
  assign: (string | null)[][];
  /** 시간 칸마다 예상 점수 (라이브 1회) */
  score: number[];
  /** 사람별 요약 */
  people: { id: string; total: number; byDay: Record<string, number>; segments: number }[];
  /** 빈자리가 있는 시간 칸 수 */
  emptySlots: number;
}

// 한국·일본 서버 모두 UTC+9
const OFFSET = 9 * 3600_000;
const HOUR = 3600_000;

/** 이벤트 기간을 한 시간 칸으로 나눔 (시작 시각이 정각이 아니면 다음 정각부터, 끝나는 시각 전까지) */
export function makeSlots(startAt: number, endAt: number): ShiftSlot[] {
  const slots: ShiftSlot[] = [];
  const first = Math.ceil(startAt / HOUR) * HOUR;
  for (let t = first; t < endAt && slots.length < 24 * 40; t += HOUR) {
    const d = new Date(t + OFFSET);
    slots.push({ t, day: d.toISOString().slice(0, 10), hour: d.getUTCHours() });
  }
  return slots;
}

/** 칸 목록에 나오는 날짜들 */
export const slotDays = (slots: ShiftSlot[]) => Array.from(new Set(slots.map((s) => s.day)));

// ---- 목표 가중치 (점수 단위: 팀원 4명이 모두 나와 같은 실효 스킬일 때 한 시간 점수 = 1) ----
/** 목표 시간과 1시간 차이 날 때마다 */
const W_TARGET = 1;
/** 한 번 새로 들어갈 때마다 (연속 배치를 위해) */
const W_SEGMENT = 0.04;

export function planShift(input: ShiftInput): ShiftResult {
  const { slots, people, me } = input;
  const H = slots.length;
  const P = people.length;
  const maxDay = input.maxPerDay && input.maxPerDay > 0 ? input.maxPerDay : Infinity;
  const deadline = Date.now() + (input.timeLimitMs ?? 1500);

  // ---- 한 시간 점수 ----
  const fakeDeck = { power: { total: me.power }, cards: [] } as unknown as DeckDetail;
  const cache = new Map<string, number>();
  /** 그 헬퍼가 1~5번째 스킬에 쓰는 실스업 (항상 앵콜이면 앵콜용 덱) */
  const playSkill = (p: ShiftPerson) => (p.alwaysEncore && p.encore ? encSkill(p) : p.skill);
  const rawScore = (members: number[]) => {
    const skills = members.map((p) => playSkill(people[p]));
    const key = [...skills].sort((a, b) => a - b).join(",") + "|" + encoreOf(members);
    let v = cache.get(key);
    if (v === undefined) {
      const avg = (me.skill + skills.reduce((a, b) => a + b, 0)) / 5;
      const details = [...Array(5).fill({ scoreUp: avg, lifeRecovery: 0 }), { scoreUp: encoreOf(members), lifeRecovery: 0 }];
      v = LiveCalculator.getLiveDetailByDeck(fakeDeck, FALLBACK_META, LiveType.MULTI, details, me.power * (1 + members.length)).score;
      cache.set(key, v);
    }
    return v;
  };
  const encSkill = (p: ShiftPerson) => (p.encoreSkill && p.encoreSkill > 0 ? p.encoreSkill : p.skill);
  const myEncore = me.encoreSkill && me.encoreSkill > 0 ? me.encoreSkill : me.skill;
  const encoreOf = (members: number[]) => {
    let best = -1;
    for (const p of members) {
      const q = people[p];
      if (q.encore && q.alwaysEncore && encSkill(q) > best) best = encSkill(q);
    }
    return best >= 0 ? best : myEncore;
  };
  // 기준: 팀원 4명이 모두 나와 같다고 했을 때의 점수
  const unit = (() => {
    const details = [...Array(5).fill({ scoreUp: me.skill, lifeRecovery: 0 }), { scoreUp: myEncore, lifeRecovery: 0 }];
    return LiveCalculator.getLiveDetailByDeck(fakeDeck, FALLBACK_META, LiveType.MULTI, details, me.power * 5).score || 1;
  })();
  const value = (members: number[]) => rawScore(members) / unit;

  // ---- 가능 여부 ----
  const availSet = people.map((p) => {
    const ok = new Uint8Array(H);
    slots.forEach((s, h) => {
      if (p.avail[s.day]?.includes(s.hour)) ok[h] = 1;
    });
    return ok;
  });
  const dayIndex = new Map(slotDays(slots).map((d, i) => [d, i]));
  const slotDay = slots.map((s) => dayIndex.get(s.day)!);
  const D = dayIndex.size;
  /** 바로 앞 칸이 한 시간 전인지 (러너가 쉬는 시간이 끼면 이어진 것으로 보지 않음) */
  const adj = slots.map((sl, h) => h > 0 && sl.t - slots[h - 1].t === HOUR);

  // ---- 상태 ----
  const inSlot: Uint8Array[] = people.map(() => new Uint8Array(H));
  const members: number[][] = slots.map(() => []);
  const total = new Array(P).fill(0);
  const byDay: number[][] = people.map(() => new Array(D).fill(0));
  /** 고정한(직접 고친) 시간 수: 하루 최대는 자동 배치에만 적용하므로 따로 셈 */
  const lockedDay: number[][] = people.map(() => new Array(D).fill(0));
  /** 하루 최대와 비교하는 시간 수 (고정한 시간은 빼고) */
  const autoDay = (p: number, d: number) => byDay[p][d] - lockedDay[p][d];
  const target = people.map((p) => (p.target === null || !(p.target >= 0) ? null : Math.round(p.target)));

  const put = (p: number, h: number) => {
    inSlot[p][h] = 1;
    members[h].push(p);
    total[p]++;
    byDay[p][slotDay[h]]++;
  };
  const take = (p: number, h: number) => {
    inSlot[p][h] = 0;
    members[h] = members[h].filter((x) => x !== p);
    total[p]--;
    byDay[p][slotDay[h]]--;
  };
  const canPut = (p: number, h: number) =>
    availSet[p][h] === 1 && inSlot[p][h] === 0 && members[h].length < TEAM_SIZE && autoDay(p, slotDay[h]) < maxDay;

  // 앞으로(h부터) 더 들어갈 수 있는 시간 (하루 최대 고려, 대략)
  const capacityFrom = (p: number, h: number) => {
    let cap = 0;
    const perDay = new Array(D).fill(0);
    for (let k = h; k < H; k++) {
      if (!availSet[p][k] || inSlot[p][k]) continue;
      const d = slotDay[k];
      if (autoDay(p, d) + perDay[d] >= maxDay) continue;
      perDay[d]++;
      cap++;
    }
    return cap;
  };

  // ---- 고정한 시간 (직접 고친 배치는 하루 최대를 넘어도 그대로 둠) ----
  const locked = new Uint8Array(H);
  const lockedSeats = new Map<number, (number | null)[]>();
  const indexOfId = new Map(people.map((p, i) => [p.id, i]));
  const indexOfT = new Map(slots.map((sl, h) => [sl.t, h]));
  for (const f of input.fixed ?? []) {
    const h = indexOfT.get(f.t);
    if (h === undefined) continue;
    locked[h] = 1;
    const row = f.seats.slice(0, TEAM_SIZE).map((id) => (id === null ? null : (indexOfId.get(id) ?? null)));
    while (row.length < TEAM_SIZE) row.push(null);
    lockedSeats.set(h, row);
    for (const p of row)
      if (p !== null && !inSlot[p][h]) {
        put(p, h);
        lockedDay[p][slotDay[h]]++;
      }
  }

  // ---- 1) 처음 배치: 시간 순서대로, 앞 시간에 있던 사람은 이어서 ----
  for (let h = 0; h < H; h++) {
    if (locked[h]) continue;
    const need = (p: number) => (target[p] === null ? 0 : target[p]! - total[p]);
    // 이어서 들어갈 사람 (목표를 다 채운 사람은 나감)
    if (adj[h]) {
      for (const p of members[h - 1]) {
        if (canPut(p, h) && (target[p] === null || need(p) > 0)) put(p, h);
      }
    }
    // 빈자리 채우기: 목표가 급한 사람 → 실효 스킬 높은 사람 순
    const candidates = people
      .map((_, p) => p)
      .filter((p) => canPut(p, h) && (target[p] === null || need(p) > 0))
      .map((p) => {
        const urgency = target[p] === null ? 0 : need(p) / Math.max(1, capacityFrom(p, h));
        const q = people[p];
        const always = q.encore && q.alwaysEncore;
        const encoreNeed = always && !members[h].some((m) => people[m].encore && people[m].alwaysEncore) && encSkill(q) > myEncore ? 0.3 : 0;
        return { p, pri: urgency * 3 + playSkill(q) / Math.max(1, me.skill) + encoreNeed };
      })
      .sort((a, b) => b.pri - a.pri);
    for (const { p } of candidates) {
      if (members[h].length >= TEAM_SIZE) break;
      put(p, h);
    }
    // 목표를 못 채울 상황인 사람이 있는데 자리가 꽉 찼으면, 급하지 않은 사람과 바꿈
    for (const { p, pri } of candidates) {
      if (inSlot[p][h] || pri < 3 || !availSet[p][h] || autoDay(p, slotDay[h]) >= maxDay) continue;
      const out = members[h]
        .filter((m) => target[m] === null || need(m) / Math.max(1, capacityFrom(m, h)) < 0.5)
        .sort((a, b) => people[a].skill - people[b].skill)[0];
      if (out === undefined) break;
      take(out, h);
      put(p, h);
    }
  }

  // ---- 2) 다듬기: 한 사람을 다른 사람으로 (또는 빈자리를 사람으로) 바꾸기, 1~8시간 묶음 ----
  const targetCost = (p: number, t: number) => (target[p] === null ? 0 : Math.abs(t - target[p]!) * W_TARGET);
  const segAt = (p: number, h: number, inS: (k: number) => number) => (inS(h) && !(adj[h] && inS(h - 1)) ? 1 : 0);

  /** 칸 h~h+len-1에서 out을 빼고 inn을 넣을 때 좋아지는 정도 (out/inn이 -1이면 없음) */
  const tryMove = (out: number, inn: number, h: number, len: number): number => {
    let delta = 0;
    // 점수
    for (let k = h; k < h + len; k++) {
      const before = members[k];
      const after = before.filter((m) => m !== out);
      if (inn >= 0) after.push(inn);
      delta += value(after) - value(before);
    }
    // 목표 시간
    if (out >= 0) delta -= targetCost(out, total[out] - len) - targetCost(out, total[out]);
    if (inn >= 0) delta -= targetCost(inn, total[inn] + len) - targetCost(inn, total[inn]);
    // 새로 들어가는 횟수 (h-1 ~ h+len 구간만 바뀜)
    for (const p of [out, inn]) {
      if (p < 0) continue;
      const cur = (k: number) => (k >= 0 && k < H ? inSlot[p][k] : 0);
      const next = (k: number) => (k >= h && k < h + len ? (p === inn ? 1 : 0) : cur(k));
      let before = 0;
      let after = 0;
      for (let k = h; k <= Math.min(H - 1, h + len); k++) {
        before += segAt(p, k, cur);
        after += segAt(p, k, next);
      }
      delta -= (after - before) * W_SEGMENT;
    }
    return delta;
  };
  const movable = (out: number, inn: number, h: number, len: number) => {
    if (h + len > H) return false;
    for (let k = h; k < h + len; k++) if (locked[k]) return false;
    const extraDay = new Array(D).fill(0);
    for (let k = h; k < h + len; k++) {
      if (out >= 0 && !inSlot[out][k]) return false;
      if (inn >= 0) {
        if (!availSet[inn][k] || inSlot[inn][k]) return false;
        if (out < 0 && members[k].length >= TEAM_SIZE) return false;
        extraDay[slotDay[k]]++;
        if (autoDay(inn, slotDay[k]) + extraDay[slotDay[k]] > maxDay) return false;
      }
    }
    return true;
  };
  const apply = (out: number, inn: number, h: number, len: number) => {
    for (let k = h; k < h + len; k++) {
      if (out >= 0) take(out, k);
      if (inn >= 0) put(inn, k);
    }
  };

  const LENS = [1, 2, 3, 4, 6, 8];
  let improved = true;
  while (improved && Date.now() < deadline) {
    improved = false;
    for (let h = 0; h < H && Date.now() < deadline; h++) {
      if (locked[h]) continue;
      const outs = [...members[h], ...(members[h].length < TEAM_SIZE ? [-1] : [])];
      for (const out of outs) {
        let best = 1e-6;
        let bestMove: [number, number, number] | null = null;
        for (let inn = -1; inn < P; inn++) {
          if (inn === out || (inn >= 0 && !availSet[inn][h])) continue;
          if (inn < 0 && out < 0) continue;
          for (const len of LENS) {
            if (!movable(out, inn, h, len)) break;
            const d = tryMove(out, inn, h, len);
            if (d > best) {
              best = d;
              bestMove = [inn, h, len];
            }
          }
        }
        if (bestMove) {
          apply(out, bestMove[0], bestMove[1], bestMove[2]);
          improved = true;
          break; // members[h]가 바뀌었으니 이 칸은 다음 바퀴에 다시
        }
      }
    }
  }

  // ---- 결과 ----
  const dayNames = slotDays(slots);
  // 자리 정하기: 앞 시간에 있던 사람은 같은 자리에
  const seats: (number | null)[][] = [];
  for (let h = 0; h < H; h++) {
    if (locked[h]) {
      seats.push(lockedSeats.get(h)!);
      continue;
    }
    const row: (number | null)[] = Array(TEAM_SIZE).fill(null);
    const rest = [...members[h]].sort((a, b) => a - b);
    if (adj[h]) {
      seats[h - 1].forEach((p, i) => {
        if (p !== null && rest.includes(p)) {
          row[i] = p;
          rest.splice(rest.indexOf(p), 1);
        }
      });
    }
    for (const p of rest) row[row.indexOf(null)] = p;
    seats.push(row);
  }
  return {
    assign: seats.map((row) => row.map((p) => (p === null ? null : people[p].id))),
    score: members.map((m) => rawScore(m)),
    people: people.map((p, i) => {
      let segments = 0;
      for (let h = 0; h < H; h++) if (inSlot[i][h] && !(adj[h] && inSlot[i][h - 1])) segments++;
      return {
        id: p.id,
        total: total[i],
        byDay: Object.fromEntries(dayNames.map((d, k) => [d, byDay[i][k]])),
        segments,
      };
    }),
    emptySlots: members.filter((m) => m.length < TEAM_SIZE).length,
  };
}

/** 한 시간 점수: 헬퍼들이 1~5번째 스킬에 쓰는 실스업 목록과 앵콜 실스업으로 러너 점수(라이브 1회)를 계산 */
export function hourScorer(me: { power: number; skill: number }) {
  const fakeDeck = { power: { total: me.power }, cards: [] } as unknown as DeckDetail;
  return (helperSkills: number[], encore: number) => {
    const avg = (me.skill + helperSkills.reduce((a, b) => a + b, 0)) / 5;
    const details = [...Array(5).fill({ scoreUp: avg, lifeRecovery: 0 }), { scoreUp: encore, lifeRecovery: 0 }];
    return LiveCalculator.getLiveDetailByDeck(fakeDeck, FALLBACK_META, LiveType.MULTI, details, me.power * (1 + helperSkills.length))
      .score;
  };
}

/**
 * 앵콜하면 좋은 최소 실스업: 그 시간에 헬퍼 한 명(일반 실스업 own)이 앵콜용 덱(실스업 X)으로 바꿔 앵콜을 하면
 * 1~5번째 스킬의 자기 몫도 X로 바뀐다. 지금(앵콜 = current)보다 점수가 같거나 높아지는 가장 작은 X (정수 %).
 */
export function encoreThreshold(
  score: (helperSkills: number[], encore: number) => number,
  helperSkills: number[],
  own: number,
  current: number,
): number {
  const base = score(helperSkills, current);
  const others = [...helperSkills];
  others.splice(others.indexOf(own), 1);
  const ok = (x: number) => score([...others, x], x) >= base - 1e-9;
  let lo = 0;
  let hi = Math.max(current, own) + 1;
  while (!ok(hi) && hi < 5000) hi *= 2;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
