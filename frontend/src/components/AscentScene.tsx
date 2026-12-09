import { memo } from "react";
import { FIREWORKS_FROM, ZONES, sceneLevel } from "../game/ascent";

/**
 * The play screen's backdrop: a tall pixel-art cutaway of the house, one 192×108 screen per
 * zone, stacked sky (top) to floor (bottom). As the round's votes add up the view climbs it,
 * like Krillion's shrimp sinking: the floor, the public gallery, the rafters, the clock tower,
 * then the night sky. Each zone has a little life of its own.
 */

const W = 192;
const ZONE_H = 108;
const WORLD_H = ZONE_H * ZONES.length;

/** Top edge of zone i (0 = floor) in world coordinates. */
const top = (i: number) => WORLD_H - (i + 1) * ZONE_H;

/** A small deterministic random sequence, so the stars and the crowd never reshuffle. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const SKIN = ["#f1c7a3", "#a8714d", "#d9a47c", "#7a4b2f", "#e8b896", "#5c3a24"];
const HAIR = ["#2a1f16", "#1b1410", "#6b3e1e", "#c99b3d", "#1b1410", "#7d8db0"];
const COAT = ["#26314f", "#3b2a4f", "#1c3350", "#40203a", "#34405e", "#2c2c3a", "#4a3220"];

// ---- floor ------------------------------------------------------------------------------

function Floor() {
  const T = top(0);
  return (
    <g>
      {Array.from({ length: 12 }, (_, i) => (
        <rect key={i} x={i * 16 + 7} y={T + 20} width={1} height={42} fill="#0a0f22" />
      ))}
      <rect x={0} y={T + 20} width={W} height={1} fill="#24305e" />
      <rect x={0} y={T + 52} width={W} height={2} fill="#2a1f16" />
      <rect x={0} y={T + 62} width={W} height={ZONE_H - 62} fill="#0c1226" />
      {Array.from({ length: 8 }, (_, i) => {
        const half = 20 + i * 5;
        return <rect key={i} x={96 - half} y={T + 62 + i * 6} width={half * 2} height={6} fill={i % 2 ? "#1a3a2a" : "#1d4130"} />;
      })}
      <rect x={0} y={T + 62} width={W} height={1} fill="#24305e" />
      {/* the two benches, three speakers each */}
      {[
        { x: 16, cloth: "#1c3350", trim: "#4de3ff" },
        { x: 124, cloth: "#40203a", trim: "#ff4fa3" },
      ].map((d, side) =>
        <g key={d.x}>
          {[0, 1, 2].map((s) => {
            const sx = d.x + 6 + s * 16;
            const k = side * 3 + s;
            return (
              <g key={s}>
                <rect x={sx} y={T + 58} width={8} height={10} fill={COAT[k % 4]} />
                <rect x={sx + 1} y={T + 52} width={6} height={6} fill={SKIN[k]} />
                <rect x={sx + 1} y={T + 52} width={6} height={2} fill={HAIR[k]} />
              </g>
            );
          })}
          <rect x={d.x} y={T + 68} width={52} height={2} fill="#c99b3d" />
          <rect x={d.x + 1} y={T + 70} width={50} height={12} fill={d.cloth} />
          <rect x={d.x + 1} y={T + 71} width={50} height={1} fill={d.trim} opacity="0.7" />
        </g>,
      )}
      {/* the lectern, empty: you're on your way up */}
      <rect x={90} y={T + 74} width={12} height={2} fill="#7a5532" />
      <rect x={91} y={T + 76} width={10} height={14} fill="#4a3220" />
      <rect x={91} y={T + 80} width={10} height={1} fill="#ffd166" />
    </g>
  );
}

// ---- public gallery ---------------------------------------------------------------------

interface Fan {
  x: number;
  y: number;
  skin: string;
  hair: string;
  coat: string;
  /** Order in which fans start waving as the score climbs. */
  rank: number;
  delay: number;
}

const FANS: Fan[] = (() => {
  const r = rng(7);
  const fans: Fan[] = [];
  [22, 50, 78].forEach((row, ri) => {
    for (let x = 4 + ri * 3; x < W - 6; x += 9) {
      fans.push({
        x,
        y: top(1) + row,
        skin: SKIN[Math.floor(r() * SKIN.length)],
        hair: HAIR[Math.floor(r() * HAIR.length)],
        coat: COAT[Math.floor(r() * COAT.length)],
        rank: r(),
        delay: Math.round(r() * 900),
      });
    }
  });
  const order = [...fans].sort((a, b) => a.rank - b.rank);
  order.forEach((f, i) => (f.rank = i));
  return fans;
})();

const GalleryStatic = memo(function GalleryStatic() {
  const T = top(1);
  return (
    <g>
      {/* pillars between the bays */}
      {[0, 64, 128, 190].map((x) => (
        <rect key={x} x={x} y={T} width={2} height={ZONE_H} fill="#0a0f22" />
      ))}
      {/* the balcony fronts, one under each row */}
      {[22, 50, 78].map((row) => (
        <g key={row}>
          <rect x={0} y={T + row + 9} width={W} height={7} fill="#4a3220" />
          <rect x={0} y={T + row + 9} width={W} height={1} fill="#c99b3d" />
          {Array.from({ length: 48 }, (_, i) => (
            <rect key={i} x={i * 4 + 1} y={T + row + 11} width={1} height={4} fill="#2a1f16" />
          ))}
          <rect x={0} y={T + row + 15} width={W} height={1} fill="#7a5532" />
        </g>
      ))}
    </g>
  );
});

function Gallery({ wavers }: { wavers: number }) {
  return (
    <g>
      {FANS.map((f, i) => {
        const waving = f.rank < wavers;
        return (
          <g
            key={i}
            className={waving ? "fan is-waving" : "fan"}
            data-fan={i}
            style={{ animationDelay: `${f.delay}ms` }}
          >
            <rect x={f.x} y={f.y + 4} width={6} height={5} fill={f.coat} />
            <rect x={f.x + 1} y={f.y} width={4} height={4} fill={f.skin} />
            <rect x={f.x + 1} y={f.y} width={4} height={1} fill={f.hair} />
            {waving && (
              <g className="fan__arm" style={{ animationDelay: `${f.delay}ms` }}>
                <rect x={f.x + 6} y={f.y - 1} width={1} height={5} fill={f.coat} />
                <rect x={f.x + 6} y={f.y - 2} width={1} height={1} fill={f.skin} />
              </g>
            )}
          </g>
        );
      })}
      <GalleryStatic />
    </g>
  );
}

// ---- rafters ----------------------------------------------------------------------------

function Chandelier({ cx }: { cx: number }) {
  const T = top(2);
  return (
    <g>
      <rect x={cx} y={T + 15} width={1} height={30} fill="#5a4a2a" />
      <circle cx={cx + 0.5} cy={T + 44} r={18} fill="url(#ascentLamp)" shapeRendering="auto" className="ascent-glow" />
      {[-9, -3, 3, 9].map((dx) => (
        <rect key={dx} x={cx + dx - 0.5} y={T + 41} width={2} height={3} fill="#fff3c4" className="flame" />
      ))}
      <rect x={cx - 10} y={T + 44} width={21} height={2} fill="#c99b3d" />
      <rect x={cx - 12} y={T + 46} width={25} height={2} fill="#ffd166" />
      <rect x={cx - 8} y={T + 48} width={17} height={2} fill="#c99b3d" />
      <rect x={cx} y={T + 50} width={1} height={3} fill="#c99b3d" />
      {[0, 1, 2].map((m) => (
        <rect
          key={m}
          className="moth"
          x={cx + (m - 1) * 5}
          y={T + 36 + m * 2}
          width={1}
          height={1}
          fill="#e6e9f2"
          style={{ animationDelay: `${m * -700}ms`, animationDuration: `${1800 + m * 500}ms` }}
        />
      ))}
    </g>
  );
}

const Rafters = memo(function Rafters() {
  const T = top(2);
  const r = rng(3);
  return (
    <g>
      {/* the painted ceiling */}
      <rect x={0} y={T} width={W} height={14} fill="#241a33" />
      {Array.from({ length: 16 }, (_, i) => (
        <rect key={i} x={i * 12 + Math.floor(r() * 4)} y={T + 3 + Math.floor(r() * 6)} width={6 + Math.floor(r() * 4)} height={3} fill={["#3b2a4f", "#26314f", "#4a3220", "#2f4a5a"][i % 4]} />
      ))}
      <rect x={0} y={T + 13} width={W} height={1} fill="#c99b3d" />
      <rect x={0} y={T + 14} width={W} height={1} fill="#7a5532" />
      {/* beams and trusses */}
      {[30, 88].map((y) => (
        <g key={y}>
          <rect x={0} y={T + y} width={W} height={4} fill="#2a1f16" />
          <rect x={0} y={T + y} width={W} height={1} fill="#4a3220" />
        </g>
      ))}
      {[0, 48, 96, 144].map((x0) =>
        Array.from({ length: 14 }, (_, i) => (
          <g key={`${x0}-${i}`}>
            <rect x={x0 + i * 2} y={T + 34 + i * 4} width={2} height={4} fill="#1f1710" />
            <rect x={x0 + 46 - i * 2} y={T + 34 + i * 4} width={2} height={4} fill="#1f1710" />
          </g>
        )),
      )}
      {/* banners of the two sides */}
      {[
        { x: 20, cloth: "#1c3350", trim: "#4de3ff" },
        { x: 92, cloth: "#3b2a4f", trim: "#ffd166" },
        { x: 164, cloth: "#40203a", trim: "#ff4fa3" },
      ].map((b) => (
        <g key={b.x} className="banner">
          <rect x={b.x} y={T + 34} width={9} height={28} fill={b.cloth} />
          <rect x={b.x} y={T + 34} width={9} height={1} fill={b.trim} />
          <rect x={b.x + 1} y={T + 38} width={7} height={1} fill={b.trim} opacity="0.7" />
          <rect x={b.x + 3} y={T + 44} width={3} height={3} fill={b.trim} opacity="0.8" />
          <rect x={b.x} y={T + 62} width={3} height={2} fill={b.cloth} />
          <rect x={b.x + 6} y={T + 62} width={3} height={2} fill={b.cloth} />
        </g>
      ))}
      <Chandelier cx={56} />
      <Chandelier cx={136} />
    </g>
  );
});

// ---- clock tower ------------------------------------------------------------------------

function Pigeon({ x, y, delay }: { x: number; y: number; delay: number }) {
  return (
    <g className="pigeon" style={{ animationDelay: `${delay}ms` }}>
      <rect x={x} y={y + 1} width={4} height={2} fill="#7d8db0" />
      <rect x={x + 3} y={y} width={2} height={2} fill="#9aa6c4" />
      <rect x={x + 5} y={y + 1} width={1} height={1} fill="#ffb15c" />
      <rect x={x + 1} y={y + 3} width={1} height={1} fill="#ffb15c" />
    </g>
  );
}

const Tower = memo(function Tower() {
  const T = top(3);
  const r = rng(11);
  return (
    <g>
      {Array.from({ length: 14 }, (_, i) => (
        <rect key={i} className="star" x={Math.floor(r() * W)} y={T + Math.floor(r() * 60)} width={1} height={1} fill="#c9d1e0" style={{ animationDelay: `${Math.floor(r() * 3000)}ms` }} />
      ))}
      {/* the moon */}
      <rect x={24} y={T + 10} width={8} height={12} fill="#f3ead2" />
      <rect x={22} y={T + 12} width={12} height={8} fill="#f3ead2" />
      <rect x={23} y={T + 11} width={10} height={10} fill="#f3ead2" />
      <rect x={26} y={T + 14} width={2} height={2} fill="#c9d1e0" />
      <rect x={29} y={T + 18} width={2} height={1} fill="#c9d1e0" />
      {/* the tower */}
      <rect x={78} y={T} width={36} height={ZONE_H} fill="#2a2438" />
      <rect x={78} y={T} width={1} height={ZONE_H} fill="#3a3350" />
      <rect x={113} y={T} width={1} height={ZONE_H} fill="#1a1626" />
      {Array.from({ length: 13 }, (_, i) => (
        <rect key={i} x={79} y={T + 4 + i * 8} width={34} height={1} fill="#221d2e" />
      ))}
      {/* the clock */}
      <rect x={84} y={T + 30} width={24} height={20} fill="#c99b3d" />
      <rect x={86} y={T + 28} width={20} height={24} fill="#c99b3d" />
      <rect x={86} y={T + 31} width={20} height={18} fill="#f3ead2" />
      <rect x={88} y={T + 29} width={16} height={22} fill="#f3ead2" />
      {[
        [95, T + 30],
        [95, T + 48],
        [87, T + 39],
        [104, T + 39],
      ].map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={2} height={2} fill="#2a1f16" />
      ))}
      <rect x={95} y={T + 33} width={2} height={7} fill="#1b1410" />
      <rect x={96} y={T + 39} width={6} height={1} fill="#1b1410" />
      {/* belfry */}
      {[86, 100].map((x) => (
        <g key={x}>
          <rect x={x} y={T + 60} width={6} height={12} fill="#0b1020" />
          <rect x={x + 1} y={T + 59} width={4} height={1} fill="#0b1020" />
          <rect x={x + 2} y={T + 64} width={2} height={3} fill="#c99b3d" className="bell" />
        </g>
      ))}
      {/* the roof and its parapet */}
      <rect x={0} y={T + 86} width={W} height={22} fill="#3a2a2a" />
      {[90, 94, 98, 102, 106].map((y) => (
        <rect key={y} x={0} y={T + y} width={W} height={1} fill="#2a1f1f" />
      ))}
      <rect x={0} y={T + 83} width={W} height={3} fill="#5a4a3a" />
      {Array.from({ length: 24 }, (_, i) => (
        <rect key={i} x={i * 8} y={T + 80} width={4} height={3} fill="#5a4a3a" />
      ))}
      <Pigeon x={28} y={T + 76} delay={0} />
      <Pigeon x={41} y={T + 76} delay={600} />
      <Pigeon x={150} y={T + 76} delay={300} />
      <Pigeon x={170} y={T + 76} delay={1100} />
      <g className="pigeon-fly">
        <rect x={0} y={T + 22} width={4} height={2} fill="#9aa6c4" />
        <rect x={4} y={T + 21} width={2} height={2} fill="#9aa6c4" />
        <rect className="wing" x={1} y={T + 19} width={2} height={3} fill="#7d8db0" />
      </g>
    </g>
  );
});

// ---- night sky --------------------------------------------------------------------------

const Sky = memo(function Sky() {
  const T = top(4);
  const r = rng(5);
  return (
    <g>
      {Array.from({ length: 46 }, (_, i) => {
        const big = r() < 0.15;
        return (
          <rect
            key={i}
            className="star"
            x={Math.floor(r() * W)}
            y={T + Math.floor(r() * 80)}
            width={big ? 2 : 1}
            height={big ? 2 : 1}
            fill={big ? "#fff3c4" : "#c9d1e0"}
            style={{ animationDelay: `${Math.floor(r() * 3000)}ms` }}
          />
        );
      })}
      <g className="shooting-star">
        <rect x={150} y={T + 10} width={1} height={1} fill="#fff3c4" />
        <rect x={151} y={T + 9} width={2} height={1} fill="#c9d1e0" opacity="0.7" />
        <rect x={153} y={T + 8} width={2} height={1} fill="#7d8db0" opacity="0.5" />
      </g>
      {/* the top of the tower, with the flag */}
      <rect x={84} y={T + 92} width={24} height={16} fill="#2a2438" />
      <rect x={84} y={T + 90} width={24} height={2} fill="#5a4a3a" />
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x={86 + i} y={T + 90 - (i + 1) * 4} width={20 - i * 2} height={4} fill={i % 2 ? "#3a3350" : "#2a2438"} />
      ))}
      <rect x={95} y={T + 46} width={1} height={12} fill="#c9d1e0" />
      <rect className="flag" x={96} y={T + 46} width={7} height={4} fill="#ffd166" />
    </g>
  );
});

const BURSTS = [
  { x: 40, y: 22, color: "#ffd166", delay: 0 },
  { x: 150, y: 30, color: "#b07bff", delay: 500 },
  { x: 118, y: 12, color: "#4de3ff", delay: 1000 },
  { x: 62, y: 44, color: "#4fd17a", delay: 1400 },
];

function Fireworks() {
  const T = top(4);
  return (
    <g className="fireworks">
      {BURSTS.map((b) => (
        <g key={b.x} className="firework" style={{ animationDelay: `${b.delay}ms` }}>
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2;
            return [5, 9].map((d) => (
              <rect
                key={`${i}-${d}`}
                x={Math.round(b.x + Math.cos(a) * d)}
                y={Math.round(T + b.y + Math.sin(a) * d)}
                width={1}
                height={1}
                fill={d === 5 ? "#fff3c4" : b.color}
              />
            ));
          })}
        </g>
      ))}
    </g>
  );
}

// ---- the scene --------------------------------------------------------------------------

const Backdrop = memo(function Backdrop() {
  return (
    <>
      <rect width={W} height={WORLD_H} fill="url(#ascentWorld)" />
      <Sky />
      <Tower />
      <Rafters />
      <Floor />
    </>
  );
});

export function AscentScene({ progress }: { progress: number }) {
  const level = sceneLevel(progress);
  const offset = Math.round((ZONES.length - 1 - level) * ZONE_H);
  const wavers = Math.round(Math.min(1, progress / 0.8) * FANS.length);
  return (
    <div className="ascent" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${ZONE_H}`} preserveAspectRatio="xMidYMid slice" shapeRendering="crispEdges">
        <defs>
          <linearGradient id="ascentWorld" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#03040b" />
            <stop offset="20%" stopColor="#0a1132" />
            <stop offset="40%" stopColor="#141c44" />
            <stop offset="40%" stopColor="#120d18" />
            <stop offset="60%" stopColor="#140f1c" />
            <stop offset="60%" stopColor="#0e1226" />
            <stop offset="80%" stopColor="#111833" />
            <stop offset="100%" stopColor="#16204a" />
          </linearGradient>
          <radialGradient id="ascentLamp">
            <stop offset="0%" stopColor="#ffe8a8" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#ffd166" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g className="ascent__world" data-offset={offset} style={{ transform: `translateY(${-offset}px)` }}>
          <Backdrop />
          <Gallery wavers={wavers} />
          {progress >= FIREWORKS_FROM && <Fireworks />}
        </g>
      </svg>
    </div>
  );
}
