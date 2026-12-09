import { TIERS } from "../game/tiers";
import { TierIcon } from "./TierIcon";

/** The five tiers, their votes and what the house thinks of them. Tiers you reached are lit. */
export function TierLegend({ reached }: { reached: (string | null)[] }) {
  const got = new Set(reached.filter(Boolean));
  const best = [...TIERS].reverse().find((t) => got.has(t.key))?.key;
  return (
    <section className="panel legend" aria-labelledby="legend-title">
      <p className="panel__title" id="legend-title">
        THE ORDER PAPER
      </p>
      <ol className="legend__list">
        {[...TIERS].reverse().map((t) => (
          <li
            key={t.key}
            className={got.has(t.key) ? "legend__row is-lit" : "legend__row"}
            data-tier={t.key}
            style={{ ["--tier" as string]: t.color }}
          >
            <TierIcon tier={t.key} size={18} />
            <span className="legend__label">{t.label.toUpperCase()}</span>
            <span className="legend__pts">{t.points}</span>
            <span className="legend__quip">
              {t.quip}
              {t.key === best && <b className="legend__best"> ◀ your best</b>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
