import { memo, useEffect } from "react";
import { PixelButton } from "./PixelButton";

/**
 * Shown when a player types a word that only fishes for the autocorrect. A pixel-art man in
 * glasses and a beard wags a finger at them, good-naturedly, until they say sorry.
 */

const LINES: ((word: string) => string)[] = [
  (w) => `${w}? Really? Nice try. Type a real answer.`,
  (w) => `${w}? I see what you're doing. The autocorrect isn't a hint machine.`,
  (w) => `${w} is not a debate term. Back to the floor.`,
  (w) => `${w} again? Fishing for hints? Not on my watch. Give me an actual answer.`,
];

/** The word as the player typed it, with a capital first letter to start the sentence. */
function sayBack(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

const SKIN = "#8a5a3b";
const HAIR = "#1d1511";
const TEE = "#e8d8c0";
const NAVY = "#1f2a4a";

const Sprite = memo(function Sprite() {
  return (
    <svg
      className="telloff__sprite"
      viewBox="0 0 48 64"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {/* brick and wooden lattice backdrop */}
      <rect x={0} y={0} width={48} height={64} fill="#6e3b2c" />
      {[8, 16, 24, 32, 40, 48, 56].map((y) => (
        <rect key={`h${y}`} x={0} y={y} width={48} height={1} fill="#4a2a20" />
      ))}
      {[0, 8, 16, 24, 32, 40].map((y, row) =>
        [0, 1, 2, 3, 4, 5].map((c) => (
          <rect key={`v${y}-${c}`} x={c * 12 + (row % 2 ? 6 : 0)} y={y} width={1} height={8} fill="#4a2a20" />
        )),
      )}
      <rect x={0} y={0} width={4} height={64} fill="#a8793f" />
      <rect x={44} y={0} width={4} height={64} fill="#a8793f" />
      <rect x={1} y={0} width={1} height={64} fill="#7c5628" />
      <rect x={45} y={0} width={1} height={64} fill="#7c5628" />
      {/* trousers */}
      <rect x={14} y={46} width={20} height={18} fill={NAVY} />
      <rect x={23} y={52} width={2} height={12} fill="#141b33" />
      {/* tee */}
      <rect x={11} y={33} width={26} height={16} fill={TEE} />
      <rect x={19} y={32} width={10} height={2} fill={SKIN} />
      {/* resting arm (left side of picture) */}
      <rect x={7} y={34} width={5} height={13} fill={TEE} />
      <rect x={7} y={47} width={5} height={4} fill={SKIN} />
      {/* head */}
      <rect x={15} y={12} width={18} height={20} fill={SKIN} />
      <rect x={13} y={18} width={2} height={5} fill={SKIN} />
      <rect x={33} y={18} width={2} height={5} fill={SKIN} />
      {/* dark wavy hair */}
      <rect x={14} y={8} width={20} height={5} fill={HAIR} />
      <rect x={12} y={10} width={3} height={8} fill={HAIR} />
      <rect x={33} y={10} width={3} height={8} fill={HAIR} />
      <rect x={17} y={6} width={4} height={3} fill={HAIR} />
      <rect x={25} y={6} width={5} height={3} fill={HAIR} />
      <rect x={21} y={7} width={4} height={2} fill={HAIR} />
      {/* black rectangular glasses */}
      <rect x={16} y={18} width={7} height={5} fill="#dfe8f0" />
      <rect x={25} y={18} width={7} height={5} fill="#dfe8f0" />
      <rect x={18} y={19} width={2} height={3} fill="#1b1410" />
      <rect x={28} y={19} width={2} height={3} fill="#1b1410" />
      <rect x={15} y={17} width={9} height={1} fill="#0a0a0a" />
      <rect x={24} y={17} width={9} height={1} fill="#0a0a0a" />
      <rect x={15} y={23} width={9} height={1} fill="#0a0a0a" />
      <rect x={24} y={23} width={9} height={1} fill="#0a0a0a" />
      <rect x={15} y={17} width={1} height={7} fill="#0a0a0a" />
      <rect x={23} y={17} width={2} height={7} fill="#0a0a0a" />
      <rect x={32} y={17} width={1} height={7} fill="#0a0a0a" />
      {/* stern brows */}
      <rect x={16} y={15} width={7} height={1} fill={HAIR} />
      <rect x={25} y={15} width={7} height={1} fill={HAIR} />
      {/* short beard and moustache */}
      <rect x={15} y={25} width={3} height={6} fill={HAIR} />
      <rect x={30} y={25} width={3} height={6} fill={HAIR} />
      <rect x={16} y={30} width={16} height={3} fill={HAIR} />
      <rect x={19} y={26} width={10} height={2} fill={HAIR} />
      <rect x={22} y={28} width={4} height={1} fill="#6b2f2a" />
      <rect x={23} y={21} width={2} height={4} fill="#74492e" />
      {/* wagging arm, raised on the right of the picture */}
      <g className="telloff__arm">
        <rect x={36} y={34} width={5} height={7} fill={TEE} />
        <rect x={38} y={22} width={5} height={12} fill={TEE} />
        <rect x={38} y={19} width={5} height={4} fill={SKIN} />
        <rect x={39} y={11} width={2} height={8} fill={SKIN} />
      </g>
    </svg>
  );
});

interface Props {
  /** The blocked word the player typed. */
  word: string;
  /** Which telling-off this is in the play (1, 2, ...): picks the line. */
  nonce: number;
  onDismiss: () => void;
}

export function TellingOff({ word, nonce, onDismiss }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  const line = LINES[Math.max(0, nonce - 1) % LINES.length](sayBack(word));
  return (
    <div className="telloff" role="alertdialog" aria-label="A word about your answer" aria-describedby="telloff-line">
      <Sprite />
      <div className="panel telloff__bubble">
        <p id="telloff-line" className="telloff__line">
          {line}
        </p>
        <PixelButton autoFocus onClick={onDismiss}>
          APOLOGIES
        </PixelButton>
      </div>
    </div>
  );
}
