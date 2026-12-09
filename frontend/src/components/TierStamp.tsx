import { tierInfo } from "../game/tiers";
import { TierIcon } from "./TierIcon";
import type { PromptOutcome } from "../game/playMachine";

const MISS_TEXT: Record<string, string> = {
  passed: "YIELDED THE FLOOR",
  timed_out: "OUT OF TIME",
  pending: "NO CASE MADE",
  answered: "ALREADY RECORDED",
};

export function TierStamp({ result }: { result: PromptOutcome }) {
  const t = tierInfo(result.tier);
  const isMiss = !result.tier;
  return (
    <div className={`stamp${isMiss ? " stamp--miss" : ""}`} style={{ ["--tier" as string]: t.color }} role="status">
      {result.answer && <p className="stamp__answer">“{result.answer}”</p>}
      <p className="stamp__tier">
        {!isMiss && <TierIcon tier={t.key} size={22} />}
        <span className="stamp__label">{isMiss ? MISS_TEXT[result.outcome] ?? "NO CASE MADE" : t.label.toUpperCase()}</span>
      </p>
      {!isMiss && <p className="stamp__quip">{t.quip}</p>}
      {!result.unknownScore && <p className="stamp__points">+{result.points} VOTES</p>}
      {result.unknownScore && <p className="stamp__note">Scored on another visit. See the verdict at the end.</p>}
      {result.provisional && <p className="stamp__note">provisional: the house is still voting</p>}
    </div>
  );
}
