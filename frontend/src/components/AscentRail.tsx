import { ZONES, ascentProgress, railPosition } from "../game/ascent";

/** Each zone's colour on the rail, bottom to top. */
const ZONE_COLOR: Record<string, string> = {
  floor: "#4fd17a",
  gallery: "#e0a050",
  rafters: "#b07bff",
  tower: "#4d8dff",
  sky: "#ffd166",
};

/**
 * The round's progress up the house, beside the play screen: one band per zone of the
 * backdrop, lit as you pass it, and a little speaker carrying the vote total.
 */
export function AscentRail({ total, max }: { total: number; max: number }) {
  const pos = railPosition(ascentProgress(total, max));
  const band = 100 / ZONES.length;
  return (
    <div
      className="rail"
      aria-label={`${total} of ${max} votes`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={total}
    >
      <span className="rail__cap" aria-hidden="true">
        ★
      </span>
      <div className="rail__body">
        {ZONES.map((z, i) => {
          const lit = pos >= i / ZONES.length && total > 0;
          return (
            <span
              key={z.key}
              className={lit ? "rail__label is-lit" : "rail__label"}
              style={{ bottom: `${(i + 0.5) * band}%`, ["--zone" as string]: ZONE_COLOR[z.key] }}
            >
              {z.label}
            </span>
          );
        })}
        <div className="rail__track">
          {ZONES.map((z, i) => (
            <span
              key={z.key}
              className={pos >= i / ZONES.length && total > 0 ? "rail__band is-lit" : "rail__band"}
              style={{ bottom: `${i * band}%`, height: `${band}%`, ["--zone" as string]: ZONE_COLOR[z.key] }}
            />
          ))}
          <div className="rail__fill" style={{ height: `${pos * 100}%` }} />
          <div className="rail__marker" style={{ bottom: `${pos * 100}%` }}>
            <span className="rail__votes">{total}</span>
            <svg viewBox="0 0 8 10" shapeRendering="crispEdges" aria-hidden="true">
              <rect x={1} y={4} width={6} height={6} fill="#26314f" />
              <rect x={3} y={4} width={2} height={2} fill="#e6e9f2" />
              <rect x={2} y={0} width={4} height={4} fill="#f1c7a3" />
              <rect x={2} y={0} width={4} height={1} fill="#2a1f16" />
              <rect x={0} y={1} width={1} height={4} fill="#26314f" />
              <rect x={7} y={1} width={1} height={4} fill="#26314f" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
