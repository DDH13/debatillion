/**
 * The loading screen: a WSDC round in pixel art, on a 128×64 grid. Proposition and Opposition
 * sit three to a desk either side of the floor, the adjudicator presides at the back with the
 * gavel, and the speakers rise in turn — Prop 1, Opp 1, Prop 2, Opp 2, Prop 3, Opp 3.
 */

const W = 128;
const H = 64;
const DESK_TOP = 44;
const SEAT_X = { prop: [9, 22, 35], opp: [85, 98, 111] } as const;

const SKIN = ["#f1c7a3", "#a8714d", "#d9a47c", "#7a4b2f", "#e8b896", "#5c3a24"];
const HAIR = ["#2a1f16", "#1b1410", "#6b3e1e", "#1b1410", "#c99b3d", "#2a1f16"];

type Side = "prop" | "opp";

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

function Debater({ side, seat }: { side: Side; seat: number }) {
  const x = SEAT_X[side][seat];
  const turn = seat * 2 + (side === "opp" ? 1 : 0);
  const skin = SKIN[turn];
  const coat = side === "prop" ? "#26314f" : "#3b2a4f";
  // Facing the floor: Proposition looks right, Opposition looks left.
  const eyeX = side === "prop" ? x + 4 : x + 1;
  const armX = side === "prop" ? x + 6 : x - 1;
  return (
    <g className={`debater debater--${side}`} data-turn={turn} style={{ ["--turn" as string]: turn }}>
      <rect x={x} y={37} width={6} height={13} fill={coat} />
      <rect x={x + 2} y={37} width={2} height={3} fill="#e6e9f2" />
      <rect x={x + 1} y={33} width={4} height={4} fill={skin} />
      <rect x={x + 1} y={33} width={4} height={1} fill={HAIR[turn]} />
      <rect x={eyeX} y={35} width={1} height={1} fill="#1b1410" />
      {/* the speaking arm, raised only while it's their turn */}
      <g className="debater__arm">
        <rect x={armX} y={36} width={1} height={4} fill={coat} />
        <rect x={armX} y={35} width={1} height={1} fill={skin} />
      </g>
    </g>
  );
}

function Desk({ side }: { side: Side }) {
  const x = side === "prop" ? 4 : 80;
  const w = 44;
  const cloth = side === "prop" ? "#1c3350" : "#40203a";
  const trim = side === "prop" ? "#4de3ff" : "#ff4fa3";
  return (
    <g>
      {/* papers in front of each speaker */}
      {SEAT_X[side].map((sx) => (
        <rect key={sx} x={sx} y={DESK_TOP - 1} width={5} height={1} fill="#e6e9f2" opacity="0.85" />
      ))}
      <rect x={x} y={DESK_TOP} width={w} height={2} fill="#a8743a" />
      <rect x={x} y={DESK_TOP} width={w} height={1} fill="#c99b3d" />
      <rect x={x + 1} y={DESK_TOP + 2} width={w - 2} height={12} fill={cloth} />
      <rect x={x + 1} y={DESK_TOP + 3} width={w - 2} height={1} fill={trim} opacity="0.7" />
      <rect x={x + 2} y={DESK_TOP + 14} width={2} height={4} fill="#4a3220" />
      <rect x={x + w - 4} y={DESK_TOP + 14} width={2} height={4} fill="#4a3220" />
    </g>
  );
}

function Adjudicator() {
  return (
    <g>
      {/* the adjudicator, seated behind the bench */}
      <rect x={61} y={24} width={6} height={10} fill="#2c2c3a" />
      <rect x={63} y={24} width={2} height={2} fill="#e6e9f2" />
      <rect x={62} y={20} width={4} height={4} fill="#d9a47c" />
      <rect x={62} y={20} width={4} height={1} fill="#e6e9f2" />
      <rect x={63} y={22} width={1} height={1} fill="#1b1410" />
      <rect x={65} y={22} width={1} height={1} fill="#1b1410" />
      <rect x={50} y={30} width={28} height={2} fill="#7a5532" />
      <rect x={50} y={30} width={28} height={1} fill="#a8743a" />
      <rect x={51} y={32} width={26} height={8} fill="#4a3220" />
      <rect x={60} y={34} width={8} height={1} fill="#ffd166" />
      {/* the gavel */}
      <g className="debate__gavel">
        <rect x={69} y={26} width={4} height={2} fill="#ffd166" />
        <rect x={70} y={28} width={1} height={2} fill="#a8743a" />
      </g>
      <rect x={68} y={29} width={5} height={1} fill="#c99b3d" />
    </g>
  );
}

function DebateScene() {
  return (
    <div className="debate" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" preserveAspectRatio="xMidYMid meet">
        <rect width={W} height={40} fill="#0d1430" />
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x={i * 16 + 7} y={8} width={1} height={32} fill="#0a0f22" />
        ))}
        <rect x={0} y={8} width={W} height={1} fill="#24305e" />
        {/* the motion banner */}
        <rect x={48} y={3} width={32} height={8} fill="#1b2a5a" />
        <rect x={48} y={3} width={32} height={1} fill="#ffd166" />
        <rect x={48} y={10} width={32} height={1} fill="#ffd166" />
        {[52, 58, 64, 70].map((bx) => (
          <rect key={bx} x={bx} y={6} width={4} height={2} fill="#7d8db0" />
        ))}
        <rect x={0} y={40} width={W} height={H - 40} fill="#0c1226" />
        <rect x={0} y={40} width={W} height={1} fill="#24305e" />
        {Array.from({ length: 4 }, (_, i) => (
          <rect key={i} x={54 - i * 3} y={41 + i * 6} width={20 + i * 6} height={6} fill={i % 2 ? "#1a3a2a" : "#1d4130"} />
        ))}

        <Adjudicator />

        {(["prop", "opp"] as const).map((side) => (
          <g key={side}>
            {[0, 1, 2].map((seat) => (
              <Debater key={seat} side={side} seat={seat} />
            ))}
            <Desk side={side} />
          </g>
        ))}

        {/* the lectern on the floor */}
        <rect x={61} y={46} width={6} height={10} fill="#4a3220" />
        <rect x={60} y={45} width={8} height={2} fill="#7a5532" />
        <rect x={61} y={49} width={6} height={1} fill="#ffd166" />
      </svg>
      <span className="debate__side debate__side--prop" style={{ left: pct(26, W) }}>
        PROPOSITION
      </span>
      <span className="debate__side debate__side--opp" style={{ left: pct(102, W) }}>
        OPPOSITION
      </span>
    </div>
  );
}

export function Loading({ text = "CALLING THE HOUSE TO ORDER…" }: { text?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <DebateScene />
      <p className="loading__text">{text}</p>
    </div>
  );
}
