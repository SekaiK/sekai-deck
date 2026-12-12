import { getEventOptions } from "@/lib/events";
import type { Region } from "@/lib/region";
import type { ShiftEvent } from "./ShiftPlanner";

/** 시프트 짜기에 필요한 이벤트 정보만 (화면에 보내는 양을 줄임) */
export async function shiftEvents(region: Region = "kr"): Promise<ShiftEvent[]> {
  const events = await getEventOptions(region);
  return events.map((e) => ({ id: e.id, name: e.name, startAt: e.startAt, endAt: e.aggregateAt, status: e.status }));
}
