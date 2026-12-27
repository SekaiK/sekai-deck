import { NextResponse } from "next/server";
import { emptyGrowth } from "@/lib/presets";
import { RecommendError, recommendDecks, type LiveKind, type RecommendInput, type Teammate } from "@/lib/recommend";
import { regionOfRequest } from "@/lib/region";
import { withStats } from "@/lib/adminStats";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const LIVE_KINDS: LiveKind[] = ["multi", "solo", "auto"];

/** GitHub Pages 화면에서 오는 요청의 사전 확인(CORS). 허용 헤더는 next.config.mjs에서 붙음 */
export function OPTIONS() {
  return new Response(null, { status: 204 });
}

/** 팀원 입력 정리: 종합력이 있는 사람만, 최대 4명. 실효 스킬을 비우면 0%로 봄 */
function parseTeammates(v: unknown): Teammate[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((t) => ({ power: Number(t?.power), skill: Number(t?.skill ?? 0) }))
    .filter((t) => Number.isFinite(t.power) && t.power > 0 && t.power <= 1_000_000 && Number.isFinite(t.skill) && t.skill >= 0 && t.skill <= 1000)
    .slice(0, 4);
}

async function handlePOST(req: Request) {
  let body: Partial<RecommendInput>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "요청 형식이 잘못되었습니다." }, { status: 400 });
  }

  const minEff = Number(body.minEffectiveSkill);
  const input: RecommendInput = {
    eventId: Number(body.eventId),
    liveType: LIVE_KINDS.includes(body.liveType as LiveKind) ? (body.liveType as LiveKind) : "multi",
    musicId: Number.isFinite(Number(body.musicId)) && Number(body.musicId) !== 0 ? Number(body.musicId) : 74,
    difficulty: String(body.difficulty ?? "expert"),
    cards: body.cards ?? {},
    characterRanks: body.characterRanks && typeof body.characterRanks === "object" ? body.characterRanks : {},
    growth: { ...emptyGrowth(), ...(body.growth && typeof body.growth === "object" ? body.growth : {}) },
    musicTime: Number(body.musicTime) > 0 ? Math.min(600, Number(body.musicTime)) : undefined,
    fixedCardIds: Array.isArray(body.fixedCardIds)
      ? body.fixedCardIds.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 5)
      : [],
    fixedLeaderId: Number.isInteger(Number(body.fixedLeaderId)) && Number(body.fixedLeaderId) > 0 ? Number(body.fixedLeaderId) : null,
    fixedCharacterIds: Array.isArray(body.fixedCharacterIds)
      ? body.fixedCharacterIds.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 26).slice(0, 5)
      : [],
    fixedLeaderCharacterId:
      Number(body.fixedLeaderCharacterId) >= 1 && Number(body.fixedLeaderCharacterId) <= 26 ? Number(body.fixedLeaderCharacterId) : null,
    worldBloomCharacterId:
      Number(body.worldBloomCharacterId) >= 1 && Number(body.worldBloomCharacterId) <= 26 ? Number(body.worldBloomCharacterId) : null,
    teammates: parseTeammates(body.teammates),
    minEffectiveSkill: Number.isFinite(minEff) && minEff > 0 && minEff <= 1000 ? minEff : null,
    // 덱 비교: 카드 번호 5개씩, 최대 10덱
    evaluateDecks: Array.isArray(body.evaluateDecks)
      ? body.evaluateDecks
          .slice(0, 10)
          .map((ids) => (Array.isArray(ids) ? ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 5) : []))
      : undefined,
    // 목표 덱 가이드라인: 목표 실효 스킬(없어도 됨), 앵콜 덱(속성별) 여부, 헬퍼 덱 유닛
    guide:
      body.guide && typeof body.guide === "object"
        ? {
            target: Number(body.guide.target) > 0 && Number(body.guide.target) <= 1000 ? Number(body.guide.target) : null,
            encore: Boolean(body.guide.encore),
            unit: typeof body.guide.unit === "string" ? body.guide.unit : null,
          }
        : undefined,
    region: regionOfRequest(req, body.region),
  };
  if (!Number.isFinite(input.eventId) || input.eventId <= 0) {
    return NextResponse.json({ error: "이벤트 정보가 없습니다." }, { status: 400 });
  }

  try {
    return NextResponse.json(await recommendDecks(input));
  } catch (e) {
    if (e instanceof RecommendError) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    console.error(e);
    return NextResponse.json(
      { error: "덱 계산 중 문제가 생겼습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500 },
    );
  }
}

export const POST = withStats("recommend", handlePOST);
