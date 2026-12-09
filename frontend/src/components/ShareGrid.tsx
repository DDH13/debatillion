import { tierInfo } from "../game/tiers";

export function ShareGrid({ tiers, count }: { tiers: (string | null)[]; count: number }) {
  return (
    <div className="grid" aria-label="Your round, one square per prompt">
      {Array.from({ length: count }, (_, i) => {
        const t = tierInfo(tiers[i]);
        return <span key={i} className="grid__sq" style={{ background: t.color }} title={t.label} />;
      })}
    </div>
  );
}
