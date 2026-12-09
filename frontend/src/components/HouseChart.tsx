import type { HouseStanding } from "../api/types";

/**
 * Where your total sits among everyone who finished the round: a blocky histogram of the
 * house's totals, your column in gold.
 */
export function HouseChart({ house, total, max, daily }: { house: HouseStanding; total: number; max: number; daily: boolean }) {
  const who = daily ? "today's house" : "this round's house";
  if (house.players <= 1) {
    return <p className="house__alone">First to divide the house. Check back later to see where you stand.</p>;
  }
  const n = house.buckets.length;
  const yours = Math.min(n - 1, Math.max(0, Math.floor((total / Math.max(1, max)) * n)));
  const peak = Math.max(...house.buckets, 1);
  const pct = Math.round(house.better_than * 100);
  return (
    <figure className="house">
      <div className="house__bars" aria-hidden="true">
        {house.buckets.map((count, i) => (
          <span key={i} className={i === yours ? "house__col is-you" : "house__col"}>
            <span className="house__bar" style={{ height: `${count ? Math.max(8, (count / peak) * 100) : 0}%` }} />
            {i === yours && <span className="house__you">YOU</span>}
          </span>
        ))}
      </div>
      <div className="house__axis" aria-hidden="true">
        <span>0</span>
        <span>{max}</span>
      </div>
      <figcaption className="house__caption">
        Better than <strong>{pct}%</strong> of {who} · {house.players} players
      </figcaption>
    </figure>
  );
}
