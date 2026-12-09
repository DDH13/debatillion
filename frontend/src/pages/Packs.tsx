import { useEffect, useState } from "react";
import { api } from "../api/endpoints";
import type { PackOut } from "../api/types";
import { ErrorPanel } from "../components/ErrorPanel";
import { Loading } from "../components/Loading";
import { PixelButton } from "../components/PixelButton";
import { useStartPlay } from "../game/useStartPlay";

export function Packs() {
  const [packs, setPacks] = useState<PackOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { start, busy, error: startError } = useStartPlay();

  useEffect(() => {
    let live = true;
    setError(null);
    api.packs().then(
      (p) => live && setPacks(p),
      (e) => live && setError(e instanceof Error ? e.message : "Could not load the packs."),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  return (
    <main className="page">
      <header className="page__head">
        <h2>PACKS</h2>
        <p className="muted">Themed rounds, any time. They don't count toward your streak.</p>
      </header>
      {startError && (
        <p className="notice" role="alert">
          {startError}
        </p>
      )}
      {error && <ErrorPanel message={error} onRetry={() => setAttempt((a) => a + 1)} />}
      {!packs && !error && <Loading text="OPENING THE ORDER PAPER…" />}
      {packs && packs.length === 0 && <p className="panel muted">No packs yet.</p>}
      {packs && packs.length > 0 && (
        <ul className="list">
          {packs.map((p) => (
            <li key={p.slug} className="panel list__item">
              <div>
                <h3>{p.title}</h3>
                {p.description && <p className="muted">{p.description}</p>}
                <p className="muted" style={{ fontSize: "1rem" }}>
                  {p.prompt_count} prompts in the pack
                </p>
              </div>
              <PixelButton
                variant="chip"
                disabled={!!busy || p.prompt_count === 0}
                onClick={() => start(p.slug, p.title, () => api.startPack(p.slug), { remember: true })}
              >
                {busy === p.slug ? "…" : "START ▶"}
              </PixelButton>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
