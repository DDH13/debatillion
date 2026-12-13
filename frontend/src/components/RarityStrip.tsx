import { TIERS, tierInfo } from "../game/tiers";

/** Five rising steps, lit up to your answer's tier: the climb in miniature. */
export function RarityStrip({ tier, provisional }: { tier: string; provisional: boolean }) {
  const t = tierInfo(tier);
  const level = TIERS.findIndex((x) => x.key === t.key) + 1;
  return (
    <div className="rarity" style={{ ["--tier" as string]: t.color }}>
      <span className="rarity__steps" aria-hidden="true">
        {TIERS.map((x, i) => (
          <span key={x.key} className={i < level ? "rarity__step is-lit" : "rarity__step"} style={{ height: `${(i + 1) * 20}%` }} />
        ))}
      </span>
      <span className="rarity__label">
        {t.label.toUpperCase()} · {level} of {TIERS.length}
      </span>
      {provisional && <span className="rarity__note">provisional: Silver Bullet unlocks once more players have answered</span>}
    </div>
  );
}
