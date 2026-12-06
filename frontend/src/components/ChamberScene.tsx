import { memo } from "react";

/**
 * The home page's backdrop: a WSDC round in pixel art, on a 192×108 grid. Proposition and
 * Opposition sit three to a desk either side of the floor, the adjudication panel sits at the
 * back under the motion, and the speakers rise in turn: Prop 1, Opp 1, Prop 2, Opp 2, Prop 3, Opp 3.
 */

const W = 192;
const H = 108;

type Side = "prop" | "opp";

/** Speaker seats (left edge of each 8px-wide sprite). The desks sit close enough to the
 *  middle that all six stay in frame when a narrower screen crops the sides. */
const SEAT_X: Record<Side, number[]> = { prop: [26, 42, 58], opp: [158, 142, 126] };
const DESK_X: Record<Side, number> = { prop: 22, opp: 118 };
const DESK_W = 52;
const DESK_TOP = 69;
const SEATED_Y = 56;

const SKIN = ["#f1c7a3", "#a8714d", "#d9a47c", "#7a4b2f", "#e8b896", "#5c3a24"];
const HAIR = ["#2a1f16", "#1b1410", "#6b3e1e", "#1b1410", "#c99b3d", "#2a1f16"];

function Debater({ side, seat }: { side: Side; seat: number }) {
  const x = SEAT_X[side][seat];
  const turn = seat * 2 + (side === "opp" ? 1 : 0);
  const skin = SKIN[turn];
  const coat = side === "prop" ? "#26314f" : "#3b2a4f";
  const y = SEATED_Y;
  // Facing the floor: Proposition looks right, Opposition looks left.
  const eyeX = side === "prop" ? x + 5 : x + 2;
  const armX = side === "prop" ? x + 8 : x - 2;
  return (
    <g className={`debater debater--${side}`} data-turn={turn} style={{ ["--turn" as string]: turn }}>
      <rect x={x} y={y + 6} width={8} height={10} fill={coat} />
      <rect x={x + 3} y={y + 6} width={2} height={3} fill="#e6e9f2" />
      <rect x={x + 1} y={y} width={6} height={6} fill={skin} />
      <rect x={x + 1} y={y} width={6} height={2} fill={HAIR[turn]} />
      <rect x={eyeX} y={y + 3} width={1} height={1} fill="#1b1410" />
      {/* the speaking arm, raised only while it's their turn */}
      <g className="debater__arm">
        <rect x={armX} y={y + 1} width={2} height={6} fill={coat} />
        <rect x={armX} y={y} width={2} height={1} fill={skin} />
      </g>
    </g>
  );
}

function Desk({ side }: { side: Side }) {
  const x = DESK_X[side];
  const cloth = side === "prop" ? "#1c3350" : "#40203a";
  const trim = side === "prop" ? "#4de3ff" : "#ff4fa3";
  return (
    <g className={`desk desk--${side}`}>
      {/* papers and a water glass in front of each speaker */}
      {SEAT_X[side].map((sx) => (
        <rect key={sx} x={sx + 1} y={DESK_TOP - 1} width={6} height={1} fill="#e6e9f2" opacity="0.85" />
      ))}
      <rect x={side === "prop" ? x + DESK_W - 5 : x + 3} y={DESK_TOP - 3} width={2} height={3} fill="#9fd8ff" opacity="0.6" />
      <rect x={x} y={DESK_TOP} width={DESK_W} height={2} fill="#a8743a" />
      <rect x={x} y={DESK_TOP} width={DESK_W} height={1} fill="#c99b3d" />
      <rect x={x + 1} y={DESK_TOP + 2} width={DESK_W - 2} height={13} fill={cloth} />
      <rect x={x + 1} y={DESK_TOP + 3} width={DESK_W - 2} height={1} fill={trim} opacity="0.7" />
      <text
        x={x + DESK_W / 2}
        y={DESK_TOP + 11}
        textAnchor="middle"
        fontFamily="VT323, monospace"
        fontSize={6}
        letterSpacing={0.6}
        fill={trim}
        opacity="0.9"
      >
        {side === "prop" ? "PROPOSITION" : "OPPOSITION"}
      </text>
      <rect x={x + 2} y={DESK_TOP + 15} width={2} height={4} fill="#4a3220" />
      <rect x={x + DESK_W - 4} y={DESK_TOP + 15} width={2} height={4} fill="#4a3220" />
    </g>
  );
}

function Adjudicator({ x, chair }: { x: number; chair?: boolean }) {
  return (
    <g className="adjudicator">
      <rect x={x} y={41} width={6} height={6} fill={chair ? "#2c2c3a" : "#34405e"} />
      <rect x={x + 2} y={41} width={2} height={2} fill="#e6e9f2" />
      <rect x={x + 1} y={37} width={4} height={4} fill={chair ? "#d9a47c" : x < 96 ? "#f1c7a3" : "#7a4b2f"} />
      <rect x={x + 1} y={37} width={4} height={1} fill={chair ? "#c9d1e0" : "#1b1410"} />
      <rect x={x + 2} y={39} width={1} height={1} fill="#1b1410" />
      <rect x={x + 4} y={39} width={1} height={1} fill="#1b1410" />
    </g>
  );
}

function Lamp() {
  return (
    <g>
      <rect x={95} y={0} width={2} height={12} fill="#5a4a2a" />
      <rect x={86} y={12} width={20} height={2} fill="#c99b3d" />
      <rect x={84} y={14} width={24} height={2} fill="#ffd166" />
      <rect x={88} y={16} width={16} height={2} fill="#c99b3d" />
      {[86, 92, 98, 104].map((x) => (
        <g key={x}>
          <rect x={x - 1} y={9} width={2} height={3} fill="#fff3c4" className="flame" />
        </g>
      ))}
    </g>
  );
}

export const ChamberScene = memo(function ChamberScene() {
  return (
    <div className="scene" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" shapeRendering="crispEdges">
        <defs>
          <radialGradient id="lampGlow" cx="50%" cy="14%" r="60%">
            <stop offset="0%" stopColor="#ffe8a8" stopOpacity="0.38" />
            <stop offset="45%" stopColor="#ffd166" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#ffd166" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0a0f22" />
            <stop offset="100%" stopColor="#16204a" />
          </linearGradient>
        </defs>

        {/* back wall and panelling */}
        <rect width={W} height={62} fill="url(#wall)" />
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x={i * 16 + 7} y={22} width={1} height={40} fill="#0a0f22" />
        ))}
        <rect x={0} y={22} width={W} height={1} fill="#24305e" />
        <rect x={0} y={52} width={W} height={2} fill="#2a1f16" />

        {/* gallery windows */}
        {[14, 42, 138, 166].map((x) => (
          <g key={x}>
            <rect x={x} y={4} width={12} height={14} fill="#1b2a5a" />
            <rect x={x + 2} y={2} width={8} height={2} fill="#1b2a5a" />
            <rect x={x + 5} y={2} width={2} height={16} fill="#0b1020" />
            <rect x={x} y={10} width={12} height={1} fill="#0b1020" />
            <rect x={x + 1} y={5} width={3} height={4} fill="#4de3ff" opacity="0.12" />
          </g>
        ))}

        {/* the motion, on a board behind the panel */}
        <rect x={78} y={24} width={36} height={10} fill="#1b2a5a" />
        <rect x={78} y={24} width={36} height={1} fill="#ffd166" />
        <rect x={78} y={33} width={36} height={1} fill="#ffd166" />
        {[82, 89, 96, 103].map((bx) => (
          <rect key={bx} x={bx} y={28} width={5} height={2} fill="#7d8db0" />
        ))}

        {/* floor and aisle carpet, widening toward the viewer */}
        <rect x={0} y={54} width={W} height={H - 54} fill="#0c1226" />
        {Array.from({ length: 9 }, (_, i) => {
          const y = 54 + i * 6;
          const half = 22 + i * 4;
          return <rect key={i} x={96 - half} y={y} width={half * 2} height={6} fill={i % 2 ? "#1a3a2a" : "#1d4130"} />;
        })}
        <rect x={0} y={54} width={W} height={1} fill="#24305e" />

        {/* the adjudication panel at the back; the chair keeps time with the gavel */}
        <Adjudicator x={82} />
        <Adjudicator x={93} chair />
        <Adjudicator x={104} />
        <g className="debate__gavel">
          <rect x={100} y={42} width={4} height={2} fill="#ffd166" />
          <rect x={101} y={44} width={1} height={2} fill="#a8743a" />
        </g>
        <rect x={76} y={47} width={40} height={2} fill="#7a5532" />
        <rect x={76} y={47} width={40} height={1} fill="#a8743a" />
        <rect x={77} y={49} width={38} height={7} fill="#4a3220" />
        <rect x={77} y={52} width={38} height={1} fill="#ffd166" opacity="0.6" />

        {/* the two benches: speakers first, so the desks hide their laps */}
        {(["prop", "opp"] as const).map((side) => (
          <g key={side}>
            {[0, 1, 2].map((seat) => (
              <Debater key={seat} side={side} seat={seat} />
            ))}
            <Desk side={side} />
          </g>
        ))}

        {/* the lectern on the floor between them */}
        <rect x={96} y={68} width={1} height={5} fill="#7d8db0" />
        <rect x={95} y={67} width={3} height={1} fill="#c9d1e0" />
        <rect x={90} y={73} width={12} height={2} fill="#7a5532" />
        <rect x={91} y={75} width={10} height={14} fill="#4a3220" />
        <rect x={91} y={79} width={10} height={1} fill="#ffd166" />

        <Lamp />
        <rect width={W} height={H} fill="url(#lampGlow)" className="lamp-glow" shapeRendering="auto" />
      </svg>
    </div>
  );
});
