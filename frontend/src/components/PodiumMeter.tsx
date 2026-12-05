export function PodiumMeter({ total, max }: { total: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (total / max) * 100) : 0;
  return (
    <div className="meter" aria-label={`${total} of ${max} votes`} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={total}>
      <span className="meter__label meter__label--top">PODIUM</span>
      <div className="meter__track">
        <div className="meter__fill" style={{ height: `${pct}%` }} />
        {[25, 50, 75].map((t) => (
          <span key={t} className="meter__tick" style={{ bottom: `${t}%` }} />
        ))}
      </div>
      <span className="meter__label">FLOOR</span>
    </div>
  );
}
