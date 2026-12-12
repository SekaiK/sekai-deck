"use client";
// 시프트 짜기: 러너(1번 자리, 내 덱)가 진행하는 시간마다 헬퍼 4명을 누구로 채울지 자동으로 짜 줌.
// 서버를 쓰지 않고 브라우저에서만 계산하며, 입력한 내용은 이 브라우저에 서버(한국·일본)별로 저장된다.
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { EventStatus } from "@/lib/events";
import { regionOfPath } from "@/lib/region";
import {
  encoreThreshold,
  hourScorer,
  makeSlots,
  planShift,
  slotDays,
  TEAM_SIZE,
  type ShiftPerson,
  type ShiftSlot,
} from "@/lib/shift";
import Term from "../Term";
import "./shift.css";

export interface ShiftEvent {
  id: number;
  name: string;
  startAt: number;
  endAt: number;
  status: EventStatus;
}

/** 표 한 줄 (입력 중인 글자 그대로 보관) */
interface PersonInput {
  id: string;
  name: string;
  /** "" = 시간 없음 */
  target: string;
  skill: string;
  /** 앵콜 가능 (앵콜용 덱이 있음) */
  encore: boolean;
  /** 앵콜용 덱의 실스업 ("" = 실스업과 같음) */
  encoreSkill: string;
  /** 모든 시간 앵콜 */
  alwaysEncore: boolean;
  avail: Record<string, number[]>;
}

interface Saved {
  /** 고른 이벤트 id, 또는 "custom"(기간 직접 입력) */
  event: number | "custom" | null;
  customStart: string;
  customEnd: string;
  myPower: string;
  mySkill: string;
  /** 러너가 앵콜을 할 때의 실스업 ("" = 실스업과 같음) */
  myEncore: string;
  /** 러너가 진행할 수 있는 시간 (날짜 → 시) */
  runnerAvail: Record<string, number[]>;
  maxPerDay: string;
  people: PersonInput[];
  /** 짠 시프트 (수동 수정·고정 포함). 새로고침해도 남도록 저장 */
  plan?: Plan;
}

/** 시프트 한 시간 */
interface PlanRow {
  t: number;
  day: string;
  hour: number;
  /** 헬퍼 4자리 (id, 빈자리는 null) */
  seats: (string | null)[];
  /** 고정: 다시 짤 때 이 시간은 그대로 둠 */
  locked: boolean;
  /** 직접 정한 앵콜: 헬퍼 id, null = 앵콜 없음(러너), 없으면 자동('모든 시간' 앵콜 헬퍼) */
  encore?: string | null;
}
interface Plan {
  /** 짤 때의 입력 (바뀌었는지 알아보는 값) */
  inputKey: string;
  /** 짠 뒤에 직접 수정했거나 시간을 추가함 */
  dirty: boolean;
  rows: PlanRow[];
}

const OFFSET = 9 * 3600_000; // 한국·일본 서버 시간 UTC+9
const STATUS_LABEL: Record<EventStatus, string> = { current: "현재", future: "미래", past: "과거" };
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const emptyPerson = (): PersonInput => ({
  id: newId(),
  name: "",
  target: "",
  skill: "",
  encore: false,
  encoreSkill: "",
  alwaysEncore: false,
  avail: {},
});
const defaults = (events: ShiftEvent[]): Saved => ({
  event: (events.find((e) => e.status === "current") ?? events.find((e) => e.status === "future"))?.id ?? "custom",
  customStart: "",
  customEnd: "",
  myPower: "",
  mySkill: "",
  myEncore: "",
  runnerAvail: {},
  maxPerDay: "",
  people: [emptyPerson(), emptyPerson(), emptyPerson(), emptyPerson()],
});

/** 시프트 프리셋 묶음 */
interface Store {
  activeId: string;
  items: { id: string; name: string; updatedAt: number; data: Saved }[];
}
const newStore = (events: ShiftEvent[]): Store => {
  const id = newId();
  return { activeId: id, items: [{ id, name: "시프트 1", updatedAt: Date.now(), data: defaults(events) }] };
};
/** 저장해 둔 값을 지금 형식에 맞춤 (빠진 칸은 기본값) */
function normalize(v: Partial<Saved>, events: ShiftEvent[]): Saved {
  const base = defaults(events);
  return {
    ...base,
    ...v,
    // 저장한 이벤트가 목록에서 사라졌으면 기본 이벤트로
    event: v.event === "custom" || events.some((e) => e.id === v.event) ? (v.event as Saved["event"]) : base.event,
    people: Array.isArray(v.people) && v.people.length > 0 ? v.people.map((p) => ({ ...emptyPerson(), ...p })) : base.people,
    runnerAvail: v.runnerAvail && typeof v.runnerAvail === "object" ? v.runnerAvail : {},
  };
}

/** "2026-12-12T15:00" (서버 시간) → ms */
const parseLocal = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - OFFSET : NaN;
};
/** ms → "2026-12-12T15:00" (서버 시간) */
const toLocal = (t: number) => new Date(t + OFFSET).toISOString().slice(0, 16);
/** "2026-12-12" → "12/12(토)" */
const dayLabel = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEK[d.getUTCDay()]})`;
};
const num = (v: string) => {
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) ? n : NaN;
};
/** 사람마다 다른 색 (이어서 들어간 사람을 한눈에 보도록) */
const hue = (i: number) => (i * 137.508) % 360;

export default function ShiftPlanner({ events }: { events: ShiftEvent[] }) {
  const region = regionOfPath(usePathname());
  const storageKey = `sekai-deck-kr:shift:${region}`;
  // 시프트 프리셋: 여러 시프트를 저장해 두고 골라서 씀 (지금 고른 시프트는 고칠 때마다 자동 저장)
  const [store, setStore] = useState<Store>(() => newStore(events));
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [runnerOpen, setRunnerOpen] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const active = store.items.find((it) => it.id === store.activeId) ?? store.items[0];
  const s = active.data;
  const setS = (fn: (x: Saved) => Saved) =>
    setStore((st) => ({
      ...st,
      items: st.items.map((it) => (it.id === st.activeId ? { ...it, data: fn(it.data), updatedAt: Date.now() } : it)),
    }));

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const v = JSON.parse(raw) as Partial<Store> & Partial<Saved>;
        if (Array.isArray(v.items) && v.items.length > 0) {
          const items = v.items.map((it, i) => ({
            id: String(it.id ?? newId()),
            name: String(it.name ?? `시프트 ${i + 1}`),
            updatedAt: Number(it.updatedAt) || Date.now(),
            data: normalize(it.data ?? {}, events),
          }));
          setStore({ activeId: items.some((it) => it.id === v.activeId) ? String(v.activeId) : items[0].id, items });
        } else {
          // 예전 형식(시프트 하나만 저장)이면 첫 프리셋으로 옮김
          const first = newStore(events);
          first.items[0].data = normalize(v, events);
          setStore(first);
        }
      }
    } catch {
      // 저장소를 못 쓰면 기본값
    }
    setLoaded(true);
  }, [storageKey, events]);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(store));
    } catch {
      // 무시
    }
  }, [store, loaded, storageKey]);

  // ---- 프리셋 다루기 ----
  const select = (id: string) => {
    setStore((st) => ({ ...st, activeId: id }));
    setOpen(null);
    setError(null);
    setCopied(false);
    setConfirmDelete(false);
  };
  const nextName = () => {
    let n = store.items.length + 1;
    while (store.items.some((it) => it.name === `시프트 ${n}`)) n++;
    return `시프트 ${n}`;
  };
  /** 새 시프트: 러너 덱 수치만 가져오고 나머지는 처음부터 */
  const createNew = () => {
    const data = { ...defaults(events), myPower: s.myPower, mySkill: s.mySkill, myEncore: s.myEncore };
    const item = { id: newId(), name: nextName(), updatedAt: Date.now(), data };
    setStore((st) => ({ activeId: item.id, items: [...st.items, item] }));
    setOpen(null);
    setError(null);
  };
  /** 지금 시프트를 그대로 복사해서 새 시프트로 */
  const duplicate = () => {
    const item = { id: newId(), name: `${active.name} 복사본`, updatedAt: Date.now(), data: JSON.parse(JSON.stringify(s)) as Saved };
    setStore((st) => ({ activeId: item.id, items: [...st.items, item] }));
  };
  const remove = () => {
    setStore((st) => {
      const items = st.items.filter((it) => it.id !== st.activeId);
      return items.length > 0 ? { activeId: items[0].id, items } : newStore(events);
    });
    setConfirmDelete(false);
  };
  const rename = (name: string) =>
    setStore((st) => ({ ...st, items: st.items.map((it) => (it.id === st.activeId ? { ...it, name } : it)) }));

  const update = (patch: Partial<Saved>) => setS((x) => ({ ...x, ...patch }));
  const updatePerson = (id: string, patch: Partial<PersonInput>) =>
    setS((x) => ({ ...x, people: x.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));

  // ---- 기간 ----
  const event = typeof s.event === "number" ? events.find((e) => e.id === s.event) : undefined;
  const period =
    event !== undefined
      ? { start: event.startAt, end: event.endAt }
      : { start: parseLocal(s.customStart), end: parseLocal(s.customEnd) };
  const periodOk = Number.isFinite(period.start) && Number.isFinite(period.end) && period.end > period.start;
  const slots = useMemo(() => (periodOk ? makeSlots(period.start, period.end) : []), [periodOk, period.start, period.end]);
  const days = useMemo(() => slotDays(slots), [slots]);
  /** 날짜별로 이벤트 기간에 들어가는 시 */
  const hoursOfDay = useMemo(() => {
    const m = new Map<string, Set<number>>();
    for (const sl of slots) m.set(sl.day, (m.get(sl.day) ?? new Set()).add(sl.hour));
    return m;
  }, [slots]);

  // 러너가 진행하는 시간 칸 (시프트는 이 시간만 짬)
  const runSlots = useMemo(() => slots.filter((sl) => s.runnerAvail[sl.day]?.includes(sl.hour)), [slots, s.runnerAvail]);
  const runHours = useMemo(() => {
    const m = new Map<string, Set<number>>();
    for (const sl of runSlots) m.set(sl.day, (m.get(sl.day) ?? new Set()).add(sl.hour));
    return m;
  }, [runSlots]);

  // ---- 계산 입력 ----
  const people: ShiftPerson[] = s.people
    .filter((p) => p.name.trim() !== "")
    .map((p) => ({
      id: p.id,
      name: p.name.trim(),
      target: p.target === "" ? null : Math.max(0, Math.round(num(p.target)) || 0),
      skill: Math.max(0, num(p.skill) || 0),
      encore: p.encore,
      encoreSkill: p.encore && p.encoreSkill !== "" ? num(p.encoreSkill) || null : null,
      alwaysEncore: p.encore && p.alwaysEncore,
      avail: p.avail,
    }));
  const myPower = num(s.myPower);
  const mySkill = num(s.mySkill);
  const maxPerDay = s.maxPerDay === "" ? null : Math.max(1, Math.round(num(s.maxPerDay)) || 0) || null;
  const myEncore = s.myEncore === "" ? null : num(s.myEncore) || null;
  const inputKey = JSON.stringify([period, people, myPower, mySkill, myEncore, maxPerDay, runSlots.length, s.runnerAvail]);

  /** 러너 시간 중 그 헬퍼가 가능한 시간 (러너 시간을 아직 안 정했으면 이벤트 전체 기준) */
  const availCount = (p: PersonInput) =>
    (runSlots.length > 0 ? runSlots : slots).reduce((n, sl) => n + (p.avail[sl.day]?.includes(sl.hour) ? 1 : 0), 0);

  const run = () => {
    setError(null);
    setCopied(false);
    if (!periodOk || slots.length === 0) return setError("이벤트를 고르거나 기간을 바르게 입력해 주세요.");
    if (!(myPower > 0) || !(mySkill > 0)) return setError("러너(내 덱)의 종합력과 실스업을 입력해 주세요.");
    if (runSlots.length === 0) return setError("러너가 진행할 수 있는 시간을 칠해 주세요.");
    if (people.length === 0) return setError("헬퍼를 한 명 이상 입력해 주세요.");
    // 고정한 시간은 그대로 두고 (러너 시간에서 빠졌어도 고정했으면 남김) 나머지를 짬
    const lockedRows = (s.plan?.rows ?? []).filter((r) => r.locked);
    const byT = new Map<number, ShiftSlot>(runSlots.map((sl) => [sl.t, sl]));
    for (const r of lockedRows) if (!byT.has(r.t)) byT.set(r.t, { t: r.t, day: r.day, hour: r.hour });
    const calcSlots = [...byT.values()].sort((a, b) => a.t - b.t);
    const res = planShift({
      slots: calcSlots,
      people,
      me: { power: myPower, skill: mySkill, encoreSkill: myEncore },
      maxPerDay,
      fixed: lockedRows.map((r) => ({ t: r.t, seats: r.seats })),
    });
    const lockedT = new Set(lockedRows.map((r) => r.t));
    const lockedEnc = new Map(lockedRows.map((r) => [r.t, r.encore]));
    update({
      plan: {
        inputKey,
        dirty: false,
        rows: calcSlots.map((sl, h) =>
          lockedT.has(sl.t)
            ? { ...sl, seats: res.assign[h], locked: true, encore: lockedEnc.get(sl.t) }
            : { ...sl, seats: res.assign[h], locked: false },
        ),
      },
    });
  };

  // ---- 시프트 직접 고치기 ----
  const updatePlan = (fn: (plan: Plan) => Plan) => setS((x) => (x.plan ? { ...x, plan: fn(x.plan) } : x));
  const setSeat = (t: number, seat: number, id: string | null) =>
    updatePlan((pl) => ({
      ...pl,
      dirty: true,
      // 직접 고친 시간은 자동으로 고정
      rows: pl.rows.map((r) => {
        if (r.t !== t) return r;
        const seats = r.seats.map((v, i) => (i === seat ? id : v));
        // 앵콜로 정한 헬퍼가 빠지면 앵콜은 자동으로 되돌림
        const encore = typeof r.encore === "string" && !seats.includes(r.encore) ? undefined : r.encore;
        return { ...r, seats, encore, locked: true };
      }),
    }));
  /** 앵콜 직접 정하기 (헬퍼 id, null = 앵콜 없음) */
  const setEncore = (t: number, id: string | null) =>
    updatePlan((pl) => ({
      ...pl,
      dirty: true,
      rows: pl.rows.map((r) => (r.t === t ? { ...r, encore: id, locked: true } : r)),
    }));
  const toggleLock = (t: number) =>
    updatePlan((pl) => ({ ...pl, rows: pl.rows.map((r) => (r.t === t ? { ...r, locked: !r.locked } : r)) }));
  /** 러너가 정하지 않은 시간을 시프트에 추가 (러너 진행 시간에도 칠함) */
  const addHours = (day: string, from: number, to: number) => {
    const add = slots.filter((sl) => sl.day === day && sl.hour >= from && sl.hour < to);
    if (add.length === 0) return 0;
    setS((x) => {
      const runnerAvail = {
        ...x.runnerAvail,
        [day]: Array.from(new Set([...(x.runnerAvail[day] ?? []), ...add.map((sl) => sl.hour)])).sort((a, b) => a - b),
      };
      if (!x.plan) return { ...x, runnerAvail };
      const have = new Set(x.plan.rows.map((r) => r.t));
      const rows = [
        ...x.plan.rows,
        ...add.filter((sl) => !have.has(sl.t)).map((sl) => ({ ...sl, seats: Array(TEAM_SIZE).fill(null), locked: false })),
      ].sort((a, b) => a.t - b.t);
      return { ...x, runnerAvail, plan: { ...x.plan, dirty: true, rows } };
    });
    return add.length;
  };
  /** 대타 등 표에 없는 헬퍼 추가 (가능 시간 없이, 직접 넣을 때만 배치됨) */
  const addHelper = (name: string, skill: string) => {
    const p = { ...emptyPerson(), name, skill };
    setS((x) => ({ ...x, people: [...x.people, p] }));
    return p.id;
  };

  const grouped = {
    current: events.filter((e) => e.status === "current"),
    future: events.filter((e) => e.status === "future").sort((a, b) => a.startAt - b.startAt),
    past: events
      .filter((e) => e.status === "past")
      .sort((a, b) => b.startAt - a.startAt)
      .slice(0, 20),
  };

  if (!loaded) return <main className="page" />;

  return (
    <main className="page shift">
      <header className="masthead">
        <h1>시프트 짜기</h1>
        <p className="sub">
          1번 자리는 러너(내 덱)예요. 러너가 진행하는 시간마다 나머지 {TEAM_SIZE}자리에 어떤 헬퍼를 넣으면 좋을지 짜 줘요.
          입력한 내용은 이 브라우저에 저장돼요.
        </p>
      </header>

      {/* 시프트 프리셋 */}
      <section className="sh-presets" aria-label="저장한 시프트">
        <label className="field grow">
          <span>시프트</span>
          {renaming === active.id ? (
            <form
              className="sh-rename"
              onSubmit={(e) => {
                e.preventDefault();
                setRenaming(null);
              }}
            >
              <input
                className="sh-input"
                value={active.name}
                maxLength={30}
                autoFocus
                onChange={(e) => rename(e.target.value)}
                onBlur={() => setRenaming(null)}
                aria-label="시프트 이름"
              />
              <button type="submit">확인</button>
            </form>
          ) : (
            <select value={active.id} onChange={(e) => select(e.target.value)}>
              {store.items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name || "이름 없음"}
                </option>
              ))}
            </select>
          )}
        </label>
        <div className="sh-preset-btns">
          <button type="button" onClick={createNew}>
            + 새 시프트
          </button>
          <button type="button" onClick={duplicate}>
            복사해서 새로
          </button>
          <button type="button" onClick={() => setRenaming(active.id)}>
            이름 바꾸기
          </button>
          {confirmDelete ? (
            <>
              <button type="button" className="danger" onClick={remove}>
                정말 삭제
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)}>
                취소
              </button>
            </>
          ) : (
            <button type="button" className="danger" onClick={() => setConfirmDelete(true)}>
              삭제
            </button>
          )}
        </div>
        <p className="hint">
          지금 보고 있는 시프트는 고칠 때마다 자동으로 저장돼요. &quot;새 시프트&quot;는 러너 덱 수치만 가져와 새로 시작하고,
          &quot;복사해서 새로&quot;는 헬퍼와 짠 시프트까지 그대로 복사해요.
        </p>
      </section>

      {/* 1. 기간 */}
      <section className="shift-box" aria-labelledby="sh-period">
        <h2 id="sh-period">
          <span className="sh-no">1</span> 이벤트 기간
        </h2>
        <div className="sh-row">
          <label className="field grow">
            <span>이벤트</span>
            <select
              value={s.event ?? "custom"}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "custom") {
                  // 직접 입력으로 바꿀 때는 지금 고른 이벤트 기간을 미리 넣어 둠
                  update({
                    event: "custom",
                    customStart: s.customStart || (event ? toLocal(event.startAt) : ""),
                    customEnd: s.customEnd || (event ? toLocal(event.endAt) : ""),
                  });
                } else update({ event: Number(v) });
              }}
            >
              {(["current", "future", "past"] as EventStatus[]).map((st) =>
                grouped[st].length > 0 ? (
                  <optgroup key={st} label={`${STATUS_LABEL[st]} 이벤트`}>
                    {grouped[st].map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null,
              )}
              <option value="custom">기간 직접 입력</option>
            </select>
          </label>
          {s.event === "custom" && (
            <>
              <label className="field">
                <span>시작</span>
                <input type="datetime-local" value={s.customStart} onChange={(e) => update({ customStart: e.target.value })} />
              </label>
              <label className="field">
                <span>끝</span>
                <input type="datetime-local" value={s.customEnd} onChange={(e) => update({ customEnd: e.target.value })} />
              </label>
            </>
          )}
        </div>
        <p className="hint">
          {periodOk
            ? `${dayLabel(days[0])} ${slots[0]?.hour}시 ~ ${dayLabel(days[days.length - 1])} ${(slots[slots.length - 1]?.hour ?? 0) + 1}시, 총 ${slots.length}시간 (게임 서버 시간 기준)`
            : "시작과 끝을 입력해 주세요."}
        </p>
      </section>

      {/* 2. 러너 */}
      <section className="shift-box" aria-labelledby="sh-me">
        <h2 id="sh-me">
          <span className="sh-no">2</span> 러너 (내 덱, 1번 자리)
        </h2>
        <div className="sh-row">
          <label className="field">
            <span>
              <Term k="power" label="종합력" />
            </span>
            <input
              className="sh-input"
              inputMode="numeric"
              value={s.myPower}
              placeholder="예: 350000"
              onChange={(e) => update({ myPower: e.target.value.replace(/[^\d,]/g, "") })}
            />
          </label>
          <label className="field">
            <span>
              <Term k="effectiveSkill" label="실스업" />
            </span>
            <input
              className="sh-input"
              inputMode="decimal"
              value={s.mySkill}
              placeholder="예: 240"
              onChange={(e) => update({ mySkill: e.target.value.replace(/[^\d.]/g, "") })}
            />
          </label>
          <label className="field">
            <span>
              <Term k="encoreRole" label="앵콜 실스업" />
            </span>
            <input
              className="sh-input"
              inputMode="decimal"
              value={s.myEncore}
              placeholder="비우면 실스업과 같음"
              onChange={(e) => update({ myEncore: e.target.value.replace(/[^\d.]/g, "") })}
            />
          </label>
        </div>
        <div className="sh-runner-avail">
          <button
            type="button"
            className="sh-avail-btn"
            aria-expanded={runnerOpen}
            onClick={() => setRunnerOpen((o) => !o)}
          >
            러너 진행 시간 {runSlots.length}시간 {runnerOpen ? "▴" : "▾"}
          </button>
          <span className="hint">러너가 진행할 수 있는 시간을 칠해 주세요. 시프트는 이 시간만 짜요.</span>
        </div>
        {runnerOpen && (
          <AvailGrid
            days={days}
            hoursOfDay={hoursOfDay}
            value={s.runnerAvail}
            onChange={(runnerAvail) => update({ runnerAvail })}
          />
        )}
      </section>

      {/* 3. 헬퍼 */}
      <section className="shift-box" aria-labelledby="sh-people">
        <h2 id="sh-people">
          <span className="sh-no">3</span> 헬퍼
        </h2>
        <p className="hint">
          목표 시간은 이벤트 동안 그 헬퍼를 배치할 총 시간이에요. &quot;시간 없음&quot;이면 정해진 시간 없이 빈자리를 채워요.
          앵콜용 덱이 있는 헬퍼는 '앵콜 가능'을 체크하고 앵콜 실스업을 적어 주세요. 시프트는 일반 실스업으로 짜고, 결과 표에서 앵콜하면 좋은 최소 실스업을 알려 드려요. 처음부터 앵콜을 맡기로 했다면 '모든 시간'을 체크하세요. &quot;가능 시간&quot;을 눌러 날짜마다 같이 할 수 있는 시간을 칠해 주세요.
          진하게 테두리가 있는 칸이 러너 진행 시간이에요.
        </p>
        <div className="sh-table-wrap">
          <table className="sh-people">
            <thead>
              <tr>
                <th scope="col">이름</th>
                <th scope="col">목표 시간</th>
                <th scope="col">
                  <Term k="effectiveSkill" label="실스업" />
                </th>
                <th scope="col">
                  <Term k="encoreRole" label="앵콜 가능 (앵콜 실스업 · 모든 시간)" />
                </th>
                <th scope="col">가능 시간</th>
                <th scope="col">
                  <span className="sr-only">삭제</span>
                </th>
              </tr>
            </thead>
            {s.people.map((p, i) => (
              <tbody key={p.id} className={open === p.id ? "open" : undefined}>
                <tr className="sh-person">
                  <td className="sh-name-cell">
                    <span className="sh-dot" style={{ background: `hsl(${hue(i)} 70% 55%)` }} aria-hidden="true" />
                    <input
                      className="sh-name"
                      value={p.name}
                      placeholder={`팀원 ${i + 1}`}
                      maxLength={20}
                      onChange={(e) => updatePerson(p.id, { name: e.target.value })}
                      aria-label={`${i + 1}번째 줄 이름`}
                    />
                  </td>
                  <td data-label="목표 시간">
                    <select
                      value={p.target}
                      onChange={(e) => updatePerson(p.id, { target: e.target.value })}
                      aria-label={`${p.name || i + 1} 목표 시간`}
                    >
                      <option value="">시간 없음</option>
                      {Array.from({ length: Math.max(runSlots.length || slots.length, Number(p.target) || 0) }, (_, k) => k + 1).map((n) => (
                        <option key={n} value={String(n)}>
                          {n}시간
                        </option>
                      ))}
                    </select>
                  </td>
                  <td data-label="실스업">
                    <input
                      className="sh-skill"
                      inputMode="decimal"
                      value={p.skill}
                      placeholder="예: 230"
                      onChange={(e) => updatePerson(p.id, { skill: e.target.value.replace(/[^\d.]/g, "") })}
                      aria-label={`${p.name || i + 1} 실효 스킬`}
                    />
                  </td>
                  <td className="sh-encore-cell" data-label="앵콜 가능 (앵콜 실스업 · 모든 시간)">
                    <span className="sh-encore">
                      <input
                        type="checkbox"
                        checked={p.encore}
                        onChange={(e) => updatePerson(p.id, { encore: e.target.checked })}
                        aria-label={`${p.name || i + 1} 앵콜 가능`}
                      />
                      {p.encore && (
                        <>
                          <input
                            className="sh-skill"
                            inputMode="decimal"
                            value={p.encoreSkill}
                            placeholder="앵콜 실스업"
                            onChange={(e) => updatePerson(p.id, { encoreSkill: e.target.value.replace(/[^\d.]/g, "") })}
                            aria-label={`${p.name || i + 1} 앵콜 실스업`}
                          />
                          <label className="sh-always">
                            <input
                              type="checkbox"
                              checked={Boolean(p.alwaysEncore)}
                              onChange={(e) => updatePerson(p.id, { alwaysEncore: e.target.checked })}
                            />
                            모든 시간
                          </label>
                        </>
                      )}
                    </span>
                  </td>
                  <td data-label="가능 시간">
                    <button
                      type="button"
                      className="sh-avail-btn"
                      aria-expanded={open === p.id}
                      onClick={() => setOpen(open === p.id ? null : p.id)}
                    >
                      {availCount(p)}시간 {open === p.id ? "▴" : "▾"}
                    </button>
                  </td>
                  <td className="sh-del-cell">
                    <button
                      type="button"
                      className="sh-del"
                      aria-label={`${p.name || i + 1} 줄 삭제`}
                      onClick={() => setS((x) => ({ ...x, people: x.people.filter((q) => q.id !== p.id) }))}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
                {open === p.id && (
                  <tr className="sh-avail-row">
                    <td colSpan={6}>
                      <AvailGrid
                        days={days}
                        hoursOfDay={hoursOfDay}
                        runHours={runHours}
                        value={p.avail}
                        onChange={(avail) => updatePerson(p.id, { avail })}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            ))}
          </table>
        </div>
        <button type="button" className="sh-add" onClick={() => setS((x) => ({ ...x, people: [...x.people, emptyPerson()] }))}>
          + 줄 추가
        </button>
      </section>

      {/* 4. 조건 */}
      <section className="shift-box" aria-labelledby="sh-cond">
        <h2 id="sh-cond">
          <span className="sh-no">4</span> 조건
        </h2>
        <div className="sh-row">
          <label className="field">
            <span>헬퍼 한 사람 하루 최대</span>
            <span className="sh-unit">
              <input
                className="sh-input short"
                inputMode="numeric"
                value={s.maxPerDay}
                placeholder="제한 없음"
                onChange={(e) => update({ maxPerDay: e.target.value.replace(/[^\d]/g, "") })}
              />
              시간
            </span>
          </label>
          <button type="button" className="sh-run" onClick={run}>
            시프트 짜기
          </button>
        </div>
        <p className="hint">
          앵콜을 맡는 헬퍼가 없는 시간은 러너의 앵콜 실스업으로 계산해요. 헬퍼 종합력은 러너 종합력과 같다고 봐요.
        </p>
      </section>

      {error && (
        <section className="notice error">
          <p>{error}</p>
        </section>
      )}

      {s.plan && s.plan.rows.length > 0 && (
        <ShiftResultView
          key={active.id}
          plan={s.plan}
          people={people}
          days={days}
          hoursOfDay={hoursOfDay}
          runHours={runHours}
          changed={s.plan.inputKey !== inputKey}
          onRerun={run}
          onKeep={() => updatePlan((pl) => ({ ...pl, dirty: false, inputKey }))}
          onSeat={setSeat}
          onEncore={setEncore}
          onLock={toggleLock}
          onAddHours={addHours}
          onAddHelper={addHelper}
          title={event?.name ?? "시프트"}
          copied={copied}
          onCopied={() => setCopied(true)}
          me={{ power: myPower, skill: mySkill, encore: myEncore ?? mySkill }}
          colorOf={(id) => {
            const i = s.people.findIndex((p) => p.id === id);
            return `hsl(${hue(Math.max(0, i))} 70% 55%)`;
          }}
        />
      )}
    </main>
  );
}

/** 날짜마다 0~23시 칸을 눌러(끌어서) 가능한 시간을 칠함 */
function AvailGrid({
  days,
  hoursOfDay,
  runHours,
  value,
  onChange,
}: {
  days: string[];
  hoursOfDay: Map<string, Set<number>>;
  /** 러너 진행 시간 (표시용) */
  runHours?: Map<string, Set<number>>;
  value: Record<string, number[]>;
  onChange: (v: Record<string, number[]>) => void;
}) {
  // 끌어서 칠하기: 처음 누른 칸이 비어 있었으면 칠하기, 칠해져 있었으면 지우기
  const drag = useRef<{ on: boolean } | null>(null);
  const latest = useRef(value);
  latest.current = value;

  const setCell = (day: string, hour: number, on: boolean) => {
    const cur = new Set(latest.current[day] ?? []);
    if (on === cur.has(hour)) return;
    if (on) cur.add(hour);
    else cur.delete(hour);
    const next = { ...latest.current, [day]: [...cur].sort((a, b) => a - b) };
    latest.current = next;
    onChange(next);
  };
  const cellFromPoint = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const day = el?.dataset.day;
    const hour = el?.dataset.hour;
    return day && hour !== undefined && !el?.hasAttribute("disabled") ? { day, hour: Number(hour) } : null;
  };
  useEffect(() => {
    const end = () => (drag.current = null);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);

  const fillDay = (day: string, on: boolean) =>
    onChange({ ...value, [day]: on ? [...(hoursOfDay.get(day) ?? [])].sort((a, b) => a - b) : [] });
  const copyToAll = (day: string) => {
    const src = value[day] ?? [];
    onChange(Object.fromEntries(days.map((d) => [d, src.filter((h) => hoursOfDay.get(d)?.has(h))])));
  };

  return (
    <div className="avail">
      <p className="hint">칸을 누르거나 끌어서 칠하세요. 칠한 시간에 이 사람을 배치할 수 있어요.</p>
      <div
        className="avail-days"
        onPointerMove={(e) => {
          if (!drag.current) return;
          const c = cellFromPoint(e.clientX, e.clientY);
          if (c) setCell(c.day, c.hour, drag.current.on);
        }}
      >
        {days.map((day) => {
          const set = new Set(value[day] ?? []);
          const inEvent = hoursOfDay.get(day) ?? new Set<number>();
          return (
            <div key={day} className="avail-day">
              <div className="avail-head">
                <strong>{dayLabel(day)}</strong>
                <span className="avail-count">{[...set].filter((h) => inEvent.has(h)).length}시간</span>
                <button type="button" onClick={() => fillDay(day, true)}>
                  전체
                </button>
                <button type="button" onClick={() => fillDay(day, false)}>
                  지우기
                </button>
                <button type="button" onClick={() => copyToAll(day)}>
                  모든 날에 복사
                </button>
              </div>
              <div className="avail-cells">
                {Array.from({ length: 24 }, (_, h) => {
                  const ok = inEvent.has(h);
                  const on = ok && set.has(h);
                  return (
                    <button
                      key={h}
                      type="button"
                      className={`avail-cell${on ? " on" : ""}${runHours?.get(day)?.has(h) ? " run" : ""}`}
                      data-day={day}
                      data-hour={h}
                      disabled={!ok}
                      aria-pressed={on}
                      aria-label={`${dayLabel(day)} ${h}시`}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
                        drag.current = { on: !on };
                        setCell(day, h, !on);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setCell(day, h, !on);
                        }
                      }}
                    >
                      {h}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ShiftResultView({
  plan,
  people,
  days: allDays,
  hoursOfDay,
  runHours,
  changed,
  onRerun,
  onKeep,
  onSeat,
  onEncore,
  onLock,
  onAddHours,
  onAddHelper,
  title,
  copied,
  onCopied,
  colorOf,
  me,
}: {
  plan: Plan;
  people: ShiftPerson[];
  /** 이벤트 날짜 전체 (시간 추가용) */
  days: string[];
  hoursOfDay: Map<string, Set<number>>;
  runHours: Map<string, Set<number>>;
  /** 짠 뒤에 입력이 바뀜 */
  changed: boolean;
  onRerun: () => void;
  onKeep: () => void;
  onSeat: (t: number, seat: number, id: string | null) => void;
  onEncore: (t: number, id: string | null) => void;
  onLock: (t: number) => void;
  onAddHours: (day: string, from: number, to: number) => number;
  onAddHelper: (name: string, skill: string) => string;
  title: string;
  copied: boolean;
  onCopied: () => void;
  colorOf: (id: string) => string;
  /** 러너 (앵콜 최소 실스업 계산용) */
  me: { power: number; skill: number; encore: number };
}) {
  const rows = plan.rows;
  const byId = new Map(people.map((p) => [p.id, p]));
  const name = (id: string | null) => (id ? (byId.get(id)?.name ?? "(삭제된 헬퍼)") : "");
  const days = slotDays(rows);
  const [day, setDay] = useState(days[0]);
  const shownDay = days.includes(day) ? day : days[0];
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addDay, setAddDay] = useState(allDays[0]);
  const [addFrom, setAddFrom] = useState(0);
  const [addTo, setAddTo] = useState(1);
  const [addMsg, setAddMsg] = useState<string | null>(null);
  const [subName, setSubName] = useState("");
  const [subSkill, setSubSkill] = useState("");

  const adjacent = (i: number) => i > 0 && rows[i].t - rows[i - 1].t === 3600_000;
  const encSkill = (p: ShiftPerson) => (p.encoreSkill && p.encoreSkill > 0 ? p.encoreSkill : p.skill);
  const isAvail = (id: string, r: PlanRow) => byId.get(id)?.avail[r.day]?.includes(r.hour) ?? false;

  /** 그 시간에 앵콜을 하는 헬퍼 (앵콜 맡는 헬퍼 중 앵콜 실스업이 가장 높은 사람, 없으면 undefined) */
  /** 그 시간의 앵콜 헬퍼: 직접 정했으면 그 사람(없음이면 undefined), 아니면 '모든 시간' 앵콜 헬퍼 */
  const encoreOf = (r: PlanRow): ShiftPerson | undefined => {
    if (r.encore === null) return undefined;
    if (typeof r.encore === "string" && r.seats.includes(r.encore) && byId.get(r.encore)) return byId.get(r.encore);
    return r.seats
      .filter(Boolean)
      .map((id) => byId.get(id!))
      .filter((p): p is ShiftPerson => Boolean(p?.encore && p.alwaysEncore))
      .sort((a, b) => encSkill(b) - encSkill(a))[0];
  };
  /** 그 시간에 1~5번째 스킬에 쓰는 실스업 (앵콜을 하면 앵콜용 덱) */
  const skillIn = (p: ShiftPerson, r: PlanRow) => (encoreOf(r)?.id === p.id ? encSkill(p) : p.skill);

  // ---- 사람별 요약 (직접 고친 내용까지 반영). 앵콜을 한 시간은 따로 셈 ----
  const summary = people.map((p) => {
    let total = 0;
    let encore = 0;
    let segments = 0;
    const byDay: Record<string, number> = {};
    const encoreByDay: Record<string, number> = {};
    rows.forEach((r, i) => {
      if (!r.seats.includes(p.id)) return;
      total++;
      byDay[r.day] = (byDay[r.day] ?? 0) + 1;
      if (encoreOf(r)?.id === p.id) {
        encore++;
        encoreByDay[r.day] = (encoreByDay[r.day] ?? 0) + 1;
      }
      if (!(adjacent(i) && rows[i - 1].seats.includes(p.id))) segments++;
    });
    return { p, total, encore, segments, byDay, encoreByDay };
  });
  const anyEncore = summary.some((x) => x.encore > 0);
  const emptySlots = rows.filter((r) => r.seats.filter(Boolean).length < TEAM_SIZE).length;

  const notes: string[] = [];
  for (const { p, total } of summary) {
    if (p.target !== null && total < p.target) {
      const overlap = rows.filter((r) => p.avail[r.day]?.includes(r.hour)).length;
      notes.push(
        overlap < p.target
          ? `${p.name}: 목표 ${p.target}시간 중 ${total}시간만 배치했어요. 러너 진행 시간과 겹치는 가능 시간이 ${overlap}시간뿐이에요.`
          : `${p.name}: 목표 ${p.target}시간 중 ${total}시간만 배치했어요. (하루 최대 시간이나 다른 헬퍼와 자리가 겹쳐서)`,
      );
    }
  }
  if (emptySlots > 0) notes.push(`헬퍼가 ${TEAM_SIZE}명이 안 되는 시간이 ${emptySlots}시간 있어요. (빈자리는 표에 '빈자리'로 보여요)`);

  // 공유용 글: 같은 사람들이 이어지는 시간은 한 줄로
  const text = useMemo(() => {
    const lines = [`[${title} 시프트] (1번 러너 + 헬퍼)`];
    for (const d of days) {
      lines.push("", dayLabel(d));
      const idx = rows.map((r, i) => (r.day === d ? i : -1)).filter((i) => i >= 0);
      let start = 0;
      for (let k = 1; k <= idx.length; k++) {
        const key = (i: number) => rows[i].seats.filter(Boolean).sort().join();
        const breaks = k === idx.length || key(idx[k]) !== key(idx[start]) || !adjacent(idx[k]);
        if (breaks) {
          const from = rows[idx[start]].hour;
          const to = rows[idx[k - 1]].hour + 1;
          const names = rows[idx[start]].seats.filter(Boolean).map(name);
          lines.push(
            `${from}~${to}시: ${names.length > 0 ? names.join(", ") : "없음"}${names.length < TEAM_SIZE ? ` (빈자리 ${TEAM_SIZE - names.length})` : ""}`,
          );
          start = k;
        }
      }
    }
    return lines.join("\n");
  }, [rows, days, title]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onCopied();
    } catch {
      // 복사할 수 없으면 아래 글 상자에서 직접 복사
    }
  };
  const avgSkill = (r: PlanRow) => {
    const skills = r.seats.filter(Boolean).map((id) => (byId.get(id!) ? skillIn(byId.get(id!)!, r) : 0));
    return skills.length ? skills.reduce((a, b) => a + b, 0) / skills.length : 0;
  };
  const encoreText = (r: PlanRow) => {
    const enc = encoreOf(r);
    return enc ? `${enc.name} (${encSkill(enc)}%)` : null;
  };
  // 앵콜하면 좋은 최소 실스업: 그 시간 헬퍼 한 명이 일반 덱 대신 앵콜용 덱(실스업 X)으로 앵콜을 할 때,
  // 러너가 앵콜하는 것보다 손해가 아닌 최소 X. 누가 하든 같은 기준이 되도록 그 시간 헬퍼들의 일반 실스업 평균으로 계산.
  const score = useMemo(() => hourScorer({ power: me.power, skill: me.skill }), [me.power, me.skill]);
  const encoreMin = (r: PlanRow): number | null => {
    if (!(me.power > 0)) return null;
    const skills = r.seats
      .filter(Boolean)
      .map((id) => byId.get(id!))
      .filter((p): p is ShiftPerson => Boolean(p))
      .map((p) => p.skill);
    const mean = skills.length ? skills.reduce((a, b) => a + b, 0) / skills.length : me.skill;
    const helpers = skills.length ? Array(skills.length).fill(mean) : [mean];
    return encoreThreshold(score, helpers, mean, me.encore);
  };

  // 시간 추가: 고른 날짜에서 고를 수 있는 시
  const dayHours = [...(hoursOfDay.get(addDay) ?? [])].sort((a, b) => a - b);
  const from = dayHours.includes(addFrom) ? addFrom : (dayHours[0] ?? 0);
  const lastEnd = (dayHours[dayHours.length - 1] ?? 0) + 1;
  const to = addTo > from && addTo <= lastEnd ? addTo : from + 1;
  const submitAdd = () => {
    const n = onAddHours(addDay, from, to);
    setAddMsg(n > 0 ? `${dayLabel(addDay)} ${from}~${to}시를 추가했어요.` : "추가할 수 있는 시간이 없어요.");
    if (n > 0) setDay(addDay);
  };

  return (
    <section className="shift-box sh-result" aria-labelledby="sh-result">
      <div className="sh-result-head">
        <h2 id="sh-result">시프트</h2>
        <div className="sh-result-actions">
          <button type="button" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
            + 시간 추가
          </button>
          <button type="button" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
            {editing ? "수정 끝내기" : "수동으로 수정하기"}
          </button>
          <button type="button" onClick={copy}>
            {copied ? "복사했어요 ✓" : "글로 복사"}
          </button>
        </div>
      </div>

      {adding && (
        <div className="sh-panel">
          <p className="hint">러너 진행 시간으로 정하지 않은 시간을 시프트에 추가해요. 추가한 시간은 처음엔 빈자리예요.</p>
          <div className="sh-row">
            <label className="field">
              <span>날짜</span>
              <select
                value={addDay}
                onChange={(e) => {
                  setAddDay(e.target.value);
                  setAddMsg(null);
                }}
              >
                {allDays.map((d) => (
                  <option key={d} value={d}>
                    {dayLabel(d)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>시작</span>
              <select value={from} onChange={(e) => setAddFrom(Number(e.target.value))}>
                {dayHours.map((h) => (
                  <option key={h} value={h}>
                    {h}시{runHours.get(addDay)?.has(h) ? " (이미 있음)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>끝</span>
              <select value={to} onChange={(e) => setAddTo(Number(e.target.value))}>
                {dayHours.map((h) => h + 1).filter((h) => h > from).map((h) => (
                  <option key={h} value={h}>
                    {h}시
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="sh-small-run" onClick={submitAdd} disabled={dayHours.length === 0}>
              추가
            </button>
          </div>
          {addMsg && <p className="hint">{addMsg}</p>}
        </div>
      )}

      {editing && (
        <div className="sh-panel">
          <p className="hint">
            헬퍼 칸을 눌러 다른 사람으로 바꾸거나 비울 수 있어요. 바꾼 시간은 자동으로 🔒 고정돼서 다시 짜도 그대로 남아요. 🔒을
            눌러 고정을 풀거나 걸 수 있어요. 가능 시간이 아닌 사람을 넣으면 &quot;대타&quot;로 표시돼요. 앵콜 칸에서는 그 시간에 들어간 헬퍼 중 앵콜을 맡을 사람을 고를 수 있어요. 앵콜을 맡으면 그 헬퍼는 앵콜 실스업으로 계산돼요.
          </p>
          <div className="sh-row">
            <label className="field">
              <span>표에 없는 대타 추가</span>
              <input className="sh-input" value={subName} placeholder="이름" maxLength={20} onChange={(e) => setSubName(e.target.value)} />
            </label>
            <label className="field">
              <span>실스업</span>
              <input
                className="sh-input short"
                inputMode="decimal"
                value={subSkill}
                placeholder="예: 220"
                onChange={(e) => setSubSkill(e.target.value.replace(/[^\d.]/g, ""))}
              />
            </label>
            <button
              type="button"
              className="sh-small-run"
              disabled={!subName.trim()}
              onClick={() => {
                onAddHelper(subName.trim(), subSkill);
                setSubName("");
                setSubSkill("");
              }}
            >
              헬퍼로 추가
            </button>
          </div>
        </div>
      )}

      {(plan.dirty || changed) && (
        <div className="sh-decide">
          <p>
            {plan.dirty ? "시프트를 직접 고쳤어요." : "입력이 바뀌었어요."} 🔒 고정한 시간은 그대로 두고 나머지를 다시 자동으로
            짤까요?
          </p>
          <div className="sh-decide-btns">
            <button type="button" className="sh-small-run" onClick={onRerun}>
              나머지 다시 짜기
            </button>
            <button type="button" onClick={onKeep}>
              이대로 두기
            </button>
          </div>
        </div>
      )}

      {notes.length > 0 && (
        <ul className="sh-notes">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      <div className="sh-days" role="tablist" aria-label="날짜">
        {days.map((d) => (
          <button key={d} type="button" role="tab" aria-selected={d === shownDay} onClick={() => setDay(d)}>
            {dayLabel(d)}
          </button>
        ))}
      </div>

      <div className="sh-table-wrap">
        <table className="sh-plan">
          <thead>
            <tr>
              <th scope="col">시간</th>
              <th scope="col">1번 러너</th>
              {Array.from({ length: TEAM_SIZE }, (_, i) => (
                <th key={i} scope="col">
                  헬퍼 {i + 1}
                </th>
              ))}
              <th scope="col">앵콜</th>
              <th scope="col">앵콜하면 좋은 최소 실스업</th>
              <th scope="col">헬퍼 평균 실스업</th>
              <th scope="col">고정</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, h) => {
              if (r.day !== shownDay) return null;
              const enc = encoreText(r);
              const encMin = encoreMin(r);
              return (
                <tr key={r.t} className={r.locked ? "locked" : undefined}>
                  <th scope="row">
                    {r.hour}~{r.hour + 1}시
                  </th>
                  <td className="sh-runner">나</td>
                  {r.seats.map((id, i) => {
                    const cont = adjacent(h) && id !== null && rows[h - 1].seats[i] === id;
                    const sub = id !== null && !isAvail(id, r);
                    if (editing) {
                      return (
                        <td key={i} className="sh-cell edit" style={id ? ({ "--c": colorOf(id) } as CSSProperties) : undefined}>
                          <select
                            value={id ?? ""}
                            onChange={(e) => onSeat(r.t, i, e.target.value === "" ? null : e.target.value)}
                            aria-label={`${dayLabel(r.day)} ${r.hour}시 헬퍼 ${i + 1}`}
                          >
                            <option value="">빈자리</option>
                            {people.map((p) => (
                              <option key={p.id} value={p.id} disabled={p.id !== id && r.seats.includes(p.id)}>
                                {p.name}
                                {isAvail(p.id, r) ? "" : " (대타)"}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    }
                    return id ? (
                      <td key={i} className={`sh-cell${cont ? " cont" : ""}`} style={{ "--c": colorOf(id) } as CSSProperties}>
                        {name(id)}
                        {sub && <span className="sh-sub">대타</span>}
                      </td>
                    ) : (
                      <td key={i} className="sh-cell empty">
                        빈자리
                      </td>
                    );
                  })}
                  {editing ? (
                    <td className="sh-cell edit">
                      <select
                        value={encoreOf(r)?.id ?? ""}
                        onChange={(e) => onEncore(r.t, e.target.value === "" ? null : e.target.value)}
                        aria-label={`${dayLabel(r.day)} ${r.hour}시 앵콜`}
                      >
                        <option value="">앵콜 없음 (러너)</option>
                        {r.seats
                          .filter((id): id is string => id !== null && byId.has(id))
                          .map((id) => {
                            const p = byId.get(id)!;
                            return (
                              <option key={id} value={id}>
                                {p.name} ({encSkill(p)}%{p.encore ? "" : ", 앵콜 덱 없음"})
                              </option>
                            );
                          })}
                      </select>
                    </td>
                  ) : (
                    <td className={enc ? undefined : "sh-noenc"}>{enc ?? "앵콜 없음"}</td>
                  )}
                  <td className="sh-enc-hint" data-label="앵콜하면 좋은 최소 실스업">
                    {encMin === null ? "-" : `${encMin}%`}
                  </td>
                  <td>{Math.round(avgSkill(r))}%</td>
                  <td>
                    <button
                      type="button"
                      className="sh-lock"
                      aria-pressed={r.locked}
                      aria-label={`${dayLabel(r.day)} ${r.hour}시 ${r.locked ? "고정 풀기" : "고정하기"}`}
                      onClick={() => onLock(r.t)}
                    >
                      {r.locked ? "🔒" : "🔓"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3>헬퍼별 배치</h3>
      <div className="sh-table-wrap">
        <table className="sh-sum">
          <thead>
            <tr>
              <th scope="col">이름</th>
              <th scope="col">목표</th>
              <th scope="col">배치</th>
              {anyEncore && (
                <>
                  <th scope="col">일반</th>
                  <th scope="col">앵콜</th>
                </>
              )}
              <th scope="col">들어가는 횟수</th>
              {days.map((d) => (
                <th key={d} scope="col">
                  {dayLabel(d)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.map(({ p, total, encore, segments, byDay, encoreByDay }) => {
              const short = p.target !== null && total < p.target;
              return (
                <tr key={p.id}>
                  <th scope="row">
                    <span className="sh-dot" style={{ background: colorOf(p.id) }} aria-hidden="true" />
                    {p.name}
                  </th>
                  <td>{p.target === null ? "시간 없음" : `${p.target}시간`}</td>
                  <td className={short ? "sh-short" : undefined}>{total}시간</td>
                  {anyEncore && (
                    <>
                      <td>{total - encore}시간</td>
                      <td className={encore > 0 ? "sh-enc-count" : undefined}>{encore > 0 ? `${encore}시간` : "-"}</td>
                    </>
                  )}
                  <td>{segments}번</td>
                  {days.map((d) => (
                    <td key={d}>
                      {!byDay[d] ? "-" : byDay[d] - (encoreByDay[d] ?? 0) > 0 ? byDay[d] - (encoreByDay[d] ?? 0) : null}
                      {encoreByDay[d] ? (
                        <small className="sh-enc-day">
                          {byDay[d] - encoreByDay[d] > 0 ? " +" : ""}앵콜 {encoreByDay[d]}
                        </small>
                      ) : null}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {anyEncore && <p className="hint">배치 시간 = 일반 + 앵콜이에요. 목표 시간은 앵콜을 포함한 배치 시간으로 맞춰요.</p>}

      <details className="sh-text">
        <summary>공유용 글 보기</summary>
        <textarea readOnly value={text} rows={Math.min(20, text.split("\n").length)} />
      </details>
    </section>
  );
}
