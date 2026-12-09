import { tierInfo } from "../game/tiers";

/**
 * An 8×8 pixel badge for each tier, drawn in the tier's colour: papers (Stock Argument), a
 * quill (Fine Point), a gavel (Rare Rebuttal), a starred book (Esoteric Theory), a silver
 * bullet (Silver Bullet), and a dash for a missed prompt.
 */

type Px = [number, number, number, number, "c" | "d" | "l"];

const ICONS: Record<string, Px[]> = {
  stock_argument: [
    [1, 2, 5, 6, "d"],
    [2, 1, 5, 6, "c"],
    [3, 2, 3, 1, "d"],
    [3, 4, 3, 1, "d"],
    [3, 6, 2, 1, "d"],
  ],
  fine_point: [
    [5, 0, 2, 1, "c"],
    [4, 1, 3, 1, "c"],
    [3, 2, 3, 1, "c"],
    [2, 3, 3, 1, "c"],
    [2, 4, 2, 1, "c"],
    [1, 5, 2, 1, "d"],
    [0, 6, 2, 1, "d"],
    [0, 7, 1, 1, "l"],
  ],
  rare_rebuttal: [
    [1, 0, 5, 3, "c"],
    [0, 1, 1, 1, "c"],
    [6, 1, 1, 1, "c"],
    [3, 3, 1, 3, "d"],
    [0, 6, 7, 2, "d"],
    [1, 6, 5, 1, "c"],
  ],
  esoteric_theory: [
    [0, 2, 3, 5, "c"],
    [4, 2, 3, 5, "c"],
    [3, 3, 1, 4, "d"],
    [1, 3, 1, 1, "d"],
    [5, 3, 1, 1, "d"],
    [3, 0, 1, 1, "l"],
    [2, 1, 3, 1, "l"],
  ],
  silver_bullet: [
    [3, 0, 2, 1, "l"],
    [2, 1, 4, 3, "l"],
    [2, 4, 4, 1, "d"],
    [2, 5, 4, 3, "c"],
    [3, 1, 1, 2, "c"],
  ],
  miss: [[1, 3, 6, 2, "c"]],
};

const SHADE = { d: "rgba(0,0,0,0.38)", l: "#fff3c4" } as const;

export function TierIcon({ tier, size = 16 }: { tier: string | null | undefined; size?: number }) {
  const t = tierInfo(tier);
  const px = ICONS[t.key] ?? ICONS.miss;
  return (
    <svg
      className="tier-icon"
      data-tier={t.key}
      width={size}
      height={size}
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {px.map(([x, y, w, h, k], i) =>
        k === "c" ? (
          <rect key={i} x={x} y={y} width={w} height={h} fill={t.color} />
        ) : (
          <g key={i}>
            <rect x={x} y={y} width={w} height={h} fill={k === "d" ? t.color : SHADE.l} />
            {k === "d" && <rect x={x} y={y} width={w} height={h} fill={SHADE.d} />}
          </g>
        ),
      )}
    </svg>
  );
}
