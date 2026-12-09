import { useEffect, useRef, useState } from "react";
import {
  CLIMBER_W,
  FLOOR_Y,
  GRID_H,
  GRID_W,
  TROPHY_W,
  TROPHY_X,

  STAIR_RIGHT,
  STEP_RISE,
  revealFrame,
  stepLeft,
  stepTop,
  type RevealFrame,
} from "../game/reveal";
import { TIERS } from "../game/tiers";

/**
 * The climb to the trophy. After an accepted answer, a little speaker carries it up a
 * staircase, one step per tier, and stops on the answer's tier. Silver Bullet reaches the trophy.
 * The same length whatever the tier, never skippable; with reduced motion it is over at once.
 */

const TICK_MS = 33;
const CLIMBER_H = 12;
const TOP = TIERS.length;

/** A murmur from the house as he climbs higher. */
const CAPTIONS: Record<number, string> = {
  1: "murmurs on the backbenches",
  2: "hear, hear!",
  3: "the gallery leans in",
  4: "order! order!",
  5: "the house is on its feet",
};

function prefersReducedMotion(): boolean {
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

function Step({ k, lit }: { k: number; lit: boolean }) {
  const x = stepLeft(k);
  const y = stepTop(k);
  const w = STAIR_RIGHT - x;
  const t = TIERS[k - 1];
  return (
    <g className={lit ? "climb__step is-lit" : "climb__step"} data-step={k}>
      <rect x={x} y={y} width={w} height={STEP_RISE} fill="#4a3220" />
      <rect x={x} y={y} width={w} height={2} fill="#a8743a" />
      <rect x={x} y={y} width={w} height={1} fill="#c99b3d" />
      <rect x={x} y={y + 2} width={1} height={STEP_RISE - 2} fill="#2a1f16" />
      <rect className="climb__strip" x={x + 1} y={y + 4} width={w - 1} height={1} style={{ fill: t.color }} />
      {[0, 3].map((dx) => (
        <rect key={dx} className="climb__strip" x={STAIR_RIGHT + 1 + dx} y={y + 4} width={2} height={1} style={{ fill: t.color }} />
      ))}
    </g>
  );
}

function Climber({ f }: { f: RevealFrame }) {
  const frame = f.pose === "walk" ? (Math.floor(f.x / 2) % 2 ? "walk-b" : "walk-a") : f.pose;
  const facing = f.pose === "arrive";
  const legs: [number, number, number][] =
    frame === "walk-a"
      ? [[0, 9, 3], [4, 9, 3]]
      : frame === "walk-b"
        ? [[1, 9, 3], [3, 9, 2]]
        : frame === "hop"
          ? [[0, 9, 2], [4, 9, 2]]
          : [[1, 9, 3], [4, 9, 3]];
  return (
    <g className={`climber climber--${frame}`} transform={`translate(${f.x} ${f.y - CLIMBER_H})`}>
      {legs.map(([lx, ly, lh], i) => (
        <g key={i}>
          <rect x={lx} y={ly} width={2} height={lh} fill="#1b2238" />
          <rect x={lx} y={ly + lh - 1} width={2} height={1} fill="#0b0f1c" />
        </g>
      ))}
      <rect x={0} y={4} width={CLIMBER_W} height={5} fill="#26314f" />
      <rect x={2} y={4} width={2} height={2} fill="#e6e9f2" />
      {/* arms up, holding the placard */}
      <rect x={0} y={-1} width={1} height={5} fill="#26314f" />
      <rect x={5} y={-1} width={1} height={5} fill="#26314f" />
      <rect x={0} y={-2} width={1} height={1} fill="#f1c7a3" />
      <rect x={5} y={-2} width={1} height={1} fill="#f1c7a3" />
      <rect x={1} y={0} width={4} height={4} fill="#f1c7a3" />
      <rect x={1} y={0} width={4} height={1} fill="#2a1f16" />
      {facing ? (
        <>
          <rect x={2} y={2} width={1} height={1} fill="#1b1410" />
          <rect x={4} y={2} width={1} height={1} fill="#1b1410" />
        </>
      ) : (
        <rect x={4} y={2} width={1} height={1} fill="#1b1410" />
      )}
    </g>
  );
}

/** The prize on the top step: a gold cup on a plinth. */
function Trophy() {
  const y = stepTop(TOP);
  const x = TROPHY_X;
  return (
    <g className="trophy">
      <rect x={x} y={y - 3} width={TROPHY_W} height={3} fill="#4a3220" />
      <rect x={x} y={y - 3} width={TROPHY_W} height={1} fill="#7a5532" />
      <rect x={x + 2} y={y - 5} width={6} height={2} fill="#c99b3d" />
      <rect x={x + 4} y={y - 8} width={2} height={3} fill="#ffd166" />
      <rect x={x + 3} y={y - 9} width={4} height={1} fill="#c99b3d" />
      <rect x={x + 1} y={y - 16} width={8} height={7} fill="#ffd166" />
      <rect x={x} y={y - 16} width={10} height={1} fill="#fff3c4" />
      <rect x={x - 1} y={y - 15} width={1} height={4} fill="#c99b3d" />
      <rect x={x} y={y - 12} width={1} height={1} fill="#c99b3d" />
      <rect x={x + 10} y={y - 15} width={1} height={4} fill="#c99b3d" />
      <rect x={x + 9} y={y - 12} width={1} height={1} fill="#c99b3d" />
      <rect x={x + 2} y={y - 15} width={1} height={4} fill="#fff3c4" />
      <rect x={x + 7} y={y - 15} width={1} height={5} fill="#c99b3d" />
    </g>
  );
}

export function PodiumClimb({
  answer,
  tier,
  onDone,
  onProgress,
}: {
  answer: string;
  tier: string;
  onDone: () => void;
  onProgress?: (step: number) => void;
}) {
  const [reduce] = useState(prefersReducedMotion);
  const [elapsed, setElapsed] = useState(0);
  const done = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const f = revealFrame(reduce ? Number.MAX_SAFE_INTEGER : elapsed, tier);

  useEffect(() => {
    const finish = () => {
      if (done.current) return;
      done.current = true;
      onDoneRef.current();
    };
    if (reduce) {
      finish();
      return;
    }
    const start = Date.now();
    const id = setInterval(() => {
      const ms = Date.now() - start;
      setElapsed(ms);
      if (revealFrame(ms, tier).done) {
        clearInterval(id);
        finish();
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [reduce, tier]);

  useEffect(() => {
    onProgressRef.current?.(f.step);
  }, [f.step]);

  const best = f.pose === "arrive" && f.step === TOP;
  const caption = CAPTIONS[f.step];
  // The placard rides on his raised hands, two pixels above his head.
  const placardX = f.x + CLIMBER_W / 2;
  const placardY = f.y - CLIMBER_H - 2;

  return (
    <div className={`climb${best ? " is-best" : ""}`} aria-hidden="true">
      <svg viewBox={`0 0 ${GRID_W} ${GRID_H}`} shapeRendering="crispEdges" preserveAspectRatio="xMidYMid meet">
        <rect width={GRID_W} height={GRID_H} fill="#0a0f22" />
        {Array.from({ length: 10 }, (_, i) => (
          <rect key={i} x={i * 16 + 7} y={0} width={1} height={FLOOR_Y} fill="#0d1430" />
        ))}
        <rect x={0} y={FLOOR_Y} width={GRID_W} height={GRID_H - FLOOR_Y} fill="#1d4130" />
        <rect x={0} y={FLOOR_Y} width={GRID_W} height={1} fill="#24305e" />
        {TIERS.map((_, i) => (
          <Step key={i} k={i + 1} lit={f.step >= i + 1} />
        ))}
        <rect x={STAIR_RIGHT - 1} y={stepTop(TOP)} width={1} height={FLOOR_Y - stepTop(TOP)} fill="#2a1f16" />
        <Climber f={f} />
        <Trophy />
      </svg>

      {TIERS.map((t, i) => (
        <span
          key={t.key}
          className={f.step >= i + 1 ? "climb__label is-lit" : "climb__label"}
          style={{ top: pct(stepTop(i + 1) + 5, GRID_H), left: pct(STAIR_RIGHT + 7, GRID_W), ["--tier" as string]: t.color }}
        >
          {t.label.toUpperCase()}
          <span className="climb__pts">{` · ${t.points}`}</span>
        </span>
      ))}

      <span className="climb__floor" style={{ top: pct(FLOOR_Y + 3, GRID_H) }}>
        FLOOR
      </span>

      {caption && (
        <span key={f.step} className="climb__caption">
          {caption}
        </span>
      )}

      <span
        className={f.pose === "arrive" ? "climb__placard is-raised" : f.pose === "hop" ? "climb__placard is-hop" : "climb__placard"}
        style={{
          // Keep the whole placard inside the frame: --placard-half is half its max-width.
          left: `clamp(var(--placard-half), ${pct(placardX, GRID_W)}, calc(100% - var(--placard-half)))`,
          top: pct(placardY, GRID_H),
        }}
      >
        {`“${answer}”`}
      </span>

      {best &&
        [0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className="climb__spark"
            style={{
              left: pct(TROPHY_X + TROPHY_W / 2 + (i - 2) * 6, GRID_W),
              top: pct(stepTop(TOP) - 20 - (i % 2) * 5, GRID_H),
              animationDelay: `${i * 70}ms`,
            }}
          />
        ))}
    </div>
  );
}

