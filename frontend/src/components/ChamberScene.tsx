import { memo } from "react";

/**
 * A pixel-art debating chamber, built from rectangles on a 192×108 grid:
 * tiered green benches either side of the floor, the dispatch box in the middle,
 * the chair at the back, and a hanging lamp that lights the floor.
 */

const W = 192;
const H = 108;

const SKIN = ["#f1c7a3", "#d9a47c", "#a8714d", "#7a4b2f", "#e8b896", "#5c3a24"];
const COATS = ["#26314f", "#3b2a4f", "#1f3d3a", "#4a2b2b", "#2c2c3a", "#34405e"];

interface Member {
  x: number;
  y: number;
  skin: string;
  coat: string;
  delay: number;
}

// Bench rows, back to front. Front rows are lower on screen and reach further toward the aisle.
const ROWS = [
  { y: 64, inner: 58 },
  { y: 75, inner: 64 },
  { y: 86, inner: 70 },
];

function membersFor(side: "l" | "r"): Member[] {
  const out: Member[] = [];
  ROWS.forEach((row, ri) => {
    for (let i = 0, x = 4 + ri * 3; x < row.inner - 8; i++, x += 9 + ((i * 7 + ri) % 4)) {
      // Leave a few gaps so the benches don't look like a wall of heads.
      if ((i + ri * 2) % 5 === 3) continue;
      const k = (i * 3 + ri * 5 + (side === "r" ? 2 : 0)) % SKIN.length;
      out.push({
        x: side === "l" ? x : W - x - 6,
        y: row.y - 7,
        skin: SKIN[k],
        coat: COATS[(k + i) % COATS.length],
        delay: ((i * 37 + ri * 53 + (side === "r" ? 17 : 0)) % 30) / 10,
      });
    }
  });
  return out;
}

const MEMBERS = [...membersFor("l"), ...membersFor("r")];

function Bench({ y, inner, side }: { y: number; inner: number; side: "l" | "r" }) {
  const x = side === "l" ? 0 : W - inner;
  return (
    <g>
      {/* backrest */}
      <rect x={x} y={y - 3} width={inner} height={3} fill="#1d5236" />
      <rect x={x} y={y - 3} width={inner} height={1} fill="#2f7a4f" />
      {/* seat */}
      <rect x={x} y={y} width={inner} height={4} fill="#2f7a4f" />
      <rect x={x} y={y} width={inner} height={1} fill="#4fd17a" opacity="0.55" />
      {/* riser */}
      <rect x={x} y={y + 4} width={inner} height={7} fill="#3a2a1c" />
      <rect x={side === "l" ? inner - 1 : x} y={y - 3} width={1} height={14} fill="#5a3d22" />
    </g>
  );
}

function MemberSprite({ m }: { m: Member }) {
  return (
    <g className="member" style={{ animationDelay: `${m.delay}s` }}>
      <rect x={m.x + 1} y={m.y} width={4} height={4} fill={m.skin} />
      <rect x={m.x + 1} y={m.y} width={4} height={1} fill="#1b1410" opacity="0.6" />
      <rect x={m.x} y={m.y + 4} width={6} height={4} fill={m.coat} />
      <rect x={m.x + 2} y={m.y + 4} width={2} height={2} fill="#e6e9f2" opacity="0.8" />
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

        {/* the chair, under its canopy */}
        <rect x={84} y={24} width={24} height={4} fill="#3a2a1c" />
        <rect x={86} y={22} width={20} height={2} fill="#5a3d22" />
        <rect x={94} y={20} width={4} height={2} fill="#ffd166" />
        <rect x={88} y={28} width={16} height={26} fill="#4a3220" />
        <rect x={90} y={30} width={12} height={16} fill="#2f7a4f" />
        <rect x={90} y={30} width={12} height={1} fill="#4fd17a" opacity="0.6" />
        <rect x={86} y={46} width={20} height={4} fill="#5a3d22" />
        <rect x={86} y={46} width={20} height={1} fill="#7a5532" />

        {/* floor and aisle carpet, widening toward the viewer */}
        <rect x={0} y={54} width={W} height={H - 54} fill="#0c1226" />
        {Array.from({ length: 9 }, (_, i) => {
          const y = 54 + i * 6;
          const half = 22 + i * 4;
          return <rect key={i} x={96 - half} y={y} width={half * 2} height={6} fill={i % 2 ? "#1a3a2a" : "#1d4130"} />;
        })}
        <rect x={0} y={54} width={W} height={1} fill="#24305e" />

        {/* benches and members, back to front */}
        {ROWS.map((row, ri) => (
          <g key={ri}>
            <Bench y={row.y} inner={row.inner} side="l" />
            <Bench y={row.y} inner={row.inner} side="r" />
            {MEMBERS.filter((m) => m.y === row.y - 7).map((m, i) => (
              <MemberSprite key={`${ri}-${i}`} m={m} />
            ))}
          </g>
        ))}

        {/* the table and dispatch boxes */}
        <rect x={78} y={70} width={36} height={3} fill="#7a5532" />
        <rect x={78} y={70} width={36} height={1} fill="#a8743a" />
        <rect x={80} y={73} width={32} height={12} fill="#4a3220" />
        <rect x={82} y={75} width={28} height={1} fill="#3a2a1c" />
        <rect x={80} y={66} width={8} height={4} fill="#5a3d22" />
        <rect x={80} y={66} width={8} height={1} fill="#ffd166" opacity="0.7" />
        <rect x={104} y={66} width={8} height={4} fill="#5a3d22" />
        <rect x={104} y={66} width={8} height={1} fill="#ffd166" opacity="0.7" />
        {/* the mace */}
        <rect x={90} y={68} width={12} height={1} fill="#ffd166" />
        <rect x={101} y={67} width={2} height={3} fill="#ffd166" />

        {/* the speaker at the dispatch box */}
        <g className="speaker">
          <rect x={93} y={83} width={6} height={6} fill="#f1c7a3" />
          <rect x={93} y={83} width={6} height={2} fill="#2a1f16" />
          <rect x={91} y={89} width={10} height={9} fill="#26314f" />
          <rect x={95} y={89} width={2} height={4} fill="#e6e9f2" />
          <rect x={101} y={86} width={2} height={5} fill="#f1c7a3" className="speaker__arm" />
        </g>

        <Lamp />
        <rect width={W} height={H} fill="url(#lampGlow)" className="lamp-glow" shapeRendering="auto" />
      </svg>
    </div>
  );
});
