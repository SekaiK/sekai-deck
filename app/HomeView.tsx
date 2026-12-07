import { getMasterSnapshot } from "@/lib/master";
import { REGIONS, type Region } from "@/lib/region";
import PatchNotes from "./PatchNotes";
import StartSteps from "./StartSteps";
import { TutorialStartButton } from "./Tutorial";
import "./home.css";

const ATTR_LABEL: Record<string, string> = {
  cute: "큐트",
  cool: "쿨",
  pure: "퓨어",
  happy: "해피",
  mysterious: "미스테리어스",
};

/** 첫 화면 (한국 서버 /, 일본 서버 /jp) */
export default async function HomeView({ region }: { region: Region }) {
  const { event, characters } = await getMasterSnapshot(region);
  const charName = new Map(characters.map((c) => [c.id, c.name]));
  const bonusNames = event
    ? Array.from(new Set(event.bonusCharacters.map((b) => charName.get(b.characterId) ?? "")))
    : [];

  return (
    <main className="page home">
      <header className="home-head">
        <h1>세카이 덱 메이커</h1>
        <p className="sub">
          프로젝트 세카이 {REGIONS[region].label} 내 카드로 이벤트 포인트가 가장 높은 덱을 찾아 줘요. 아래 순서대로 하면 돼요.
        </p>
        <TutorialStartButton />
      </header>

      <StartSteps
        region={region}
        event={
          event
            ? {
                name: event.name,
                bonus: [
                  bonusNames.slice(0, 4).join(", ") + (bonusNames.length > 4 ? ` 외 ${bonusNames.length - 4}명` : ""),
                  event.bonusAttr ? `${ATTR_LABEL[event.bonusAttr]} 속성` : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
              }
            : null
        }
      />

      <PatchNotes />
    </main>
  );
}

