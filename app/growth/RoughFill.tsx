"use client";
// 내실 대충 채우기: "얼마나 했어요?"와 (선택) 가장 많이 키운 유닛을 고르면 빈칸만 어림값으로 채움
import { useState } from "react";
import type { GrowthMaster } from "@/lib/growth";
import type { Character, Unit } from "@/lib/master";
import type { Growth } from "@/lib/presets";
import { ROUGH_LEVELS, roughCount, roughFill, type RoughLevel, type RoughResult } from "@/lib/roughGrowth";

export default function RoughFill({
  master,
  characters,
  units,
  ranks,
  growth,
  onApply,
  onClearMark,
}: {
  master: GrowthMaster;
  characters: Character[];
  units: { unit: Unit; name: string }[];
  ranks: Record<number, number>;
  growth: Growth;
  /** 계산한 값을 빈칸에 넣기 */
  onApply: (r: RoughResult, level: RoughLevel, unit: Unit | null) => void;
  /** "대충 입력" 표시 지우기 */
  onClearMark: () => void;
}) {
  const [level, setLevel] = useState<RoughLevel | null>(null);
  const [unit, setUnit] = useState<Unit | "">("");
  const [msg, setMsg] = useState<string | null>(null);
  const rough = growth.rough;
  const roughLabel = rough ? ROUGH_LEVELS.find((l) => l.id === rough.level)?.label : undefined;
  const roughUnit = rough?.unit ? units.find((u) => u.unit === rough.unit)?.name : undefined;

  const preview = level ? roughCount(roughFill(master, characters, { ranks, growth }, level, unit || null)) : null;
  const previewTotal = preview ? preview.ranks + preview.areaItems + preview.gates + preview.honors : 0;

  const apply = () => {
    if (!level) return;
    const r = roughFill(master, characters, { ranks, growth }, level, unit || null);
    const n = roughCount(r);
    if (n.ranks + n.areaItems + n.gates + n.honors === 0) {
      setMsg("채울 빈칸이 없어요. 이미 모두 입력돼 있어요.");
      return;
    }
    onApply(r, level, unit || null);
    setMsg(
      `${[
        n.ranks && `캐릭터 랭크 ${n.ranks}명`,
        n.areaItems && `에어리어 아이템 ${n.areaItems}개`,
        n.gates && `게이트 ${n.gates}개`,
        n.honors && `칭호 ${n.honors}개`,
      ]
        .filter(Boolean)
        .join(", ")}를 채웠어요. 게임과 다른 칸은 아래에서 고쳐 주세요.`,
    );
  };

  return (
    <section className="rough" aria-labelledby="rough-title">
      <h2 id="rough-title">잘 모르겠으면 대충 채우기</h2>
      <p className="hint">
        얼마나 했는지만 고르면 비어 있는 칸을 비슷한 값으로 채워요. <strong>이미 입력한 칸은 그대로</strong> 둬요. 내실은 덱
        순위에는 거의 영향이 없고 포인트 숫자만 조금 달라져서, 대충이어도 안 넣는 것보다 실제에 훨씬 가까워요.
      </p>

      {rough && (
        <p className="rough-mark">
          지금 &quot;{roughLabel}&quot;{roughUnit ? ` · ${roughUnit} 많이 키움` : ""} 기준으로 대충 채운 값이 있어요.
          <button type="button" onClick={onClearMark}>
            다 맞게 고쳤어요 (표시 지우기)
          </button>
        </p>
      )}

      <fieldset className="rough-levels">
        <legend>얼마나 했어요?</legend>
        {ROUGH_LEVELS.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={level === l.id}
            onClick={() => {
              setLevel(l.id);
              setMsg(null);
            }}
          >
            <strong>{l.label}</strong>
            <small>{l.desc}</small>
          </button>
        ))}
      </fieldset>

      <div className="rough-row">
        <label className="field">
          <span>가장 많이 키운 유닛 (선택)</span>
          <select
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value as Unit | "");
              setMsg(null);
            }}
          >
            <option value="">고르지 않음</option>
            {units.map((u) => (
              <option key={u.unit} value={u.unit}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="rough-apply" disabled={!level} onClick={apply}>
          빈칸 채우기
        </button>
        {preview && !msg && (
          <span className="hint rough-preview">
            {previewTotal > 0 ? `빈칸 ${previewTotal}개를 채워요` : "채울 빈칸이 없어요"}
            {unit && " · 고른 유닛은 한 단계 높게"}
          </span>
        )}
      </div>
      {msg && <p className="hint rough-msg">{msg}</p>}
    </section>
  );
}
