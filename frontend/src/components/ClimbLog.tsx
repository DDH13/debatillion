import type { PromptResult } from "../api/types";
import { TIERS, tierInfo } from "../game/tiers";
import { TierIcon } from "./TierIcon";

const MISS_SHORT: Record<string, string> = { passed: "PASS", timed_out: "TIME", pending: "—" };

/** The round at a glance: each prompt a little stair, as high as its tier climbed. */
export function ClimbLog({ prompts }: { prompts: PromptResult[] }) {
  const summary = prompts
    .map((p) => `Prompt ${p.position}: ${p.outcome === "answered" && p.tier ? tierInfo(p.tier).label : MISS_SHORT[p.outcome] === "TIME" ? "out of time" : "passed"}`)
    .join(", ");
  return (
    <div className="climblog" role="img" aria-label={summary}>
      {prompts.map((p) => {
        const answered = p.outcome === "answered" && !!p.tier;
        const t = tierInfo(answered ? p.tier : null);
        const height = answered ? TIERS.findIndex((x) => x.key === t.key) + 1 : 0;
        return (
          <div key={p.position} className={answered ? "climblog__col" : "climblog__col is-miss"} style={{ ["--tier" as string]: t.color }}>
            <div className="climblog__stack">
              {answered && <TierIcon tier={t.key} size={20} />}
              {Array.from({ length: Math.max(1, height) }, (_, i) => (
                <span key={i} className="climblog__step" style={{ animationDelay: `${(p.position - 1) * 90 + i * 60}ms` }} />
              ))}
            </div>
            <span className="climblog__pos">{answered ? p.position : MISS_SHORT[p.outcome] ?? "—"}</span>
          </div>
        );
      })}
    </div>
  );
}
