import { TIERS } from "../game/tiers";

export function HowToPlayList() {
  return (
    <>
      <ol>
        <li>Every day the house sets seven open prompts. Everyone gets the same ones.</li>
        <li>You have 25 seconds per prompt to name one answer that holds up.</li>
        <li>A wrong answer costs nothing. Keep typing until the fuse burns out.</li>
        <li>The fewer players who gave your answer, the more votes it wins.</li>
        <li>Stuck? Pass. That prompt scores nothing, and the round moves on.</li>
        <li>Share your grid, never your answers. Come back tomorrow to keep your streak.</li>
      </ol>
      <div className="tier-legend">
        {TIERS.map((t) => (
          <span key={t.key}>
            <i style={{ background: t.color }} />
            {t.label} {t.points}
          </span>
        ))}
      </div>
    </>
  );
}
