import { useEffect, useState } from "react";
import { api } from "../api/endpoints";
import type { ArchivePage } from "../api/types";
import { ErrorPanel } from "../components/ErrorPanel";
import { Loading } from "../components/Loading";
import { PixelButton } from "../components/PixelButton";
import { useStartPlay } from "../game/useStartPlay";

function formatDate(d: string | null) {
  if (!d) return "";
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function Archive() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ArchivePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { start, busy, error: startError } = useStartPlay();

  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    api.archive(page).then(
      (d) => live && setData(d),
      (e) => live && setError(e instanceof Error ? e.message : "Could not load the archive."),
    );
    return () => {
      live = false;
    };
  }, [page, attempt]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <main className="page">
      <header className="page__head">
        <h2>ARCHIVE ⟲</h2>
        <p className="muted">Past rounds. Playing one won't touch your streak.</p>
      </header>
      {startError && (
        <p className="notice" role="alert">
          {startError}
        </p>
      )}
      {error && <ErrorPanel message={error} onRetry={() => setAttempt((a) => a + 1)} />}
      {!data && !error && <Loading text="FETCHING THE HANSARD…" />}
      {data && data.items.length === 0 && <p className="panel muted">No past rounds yet. Today's is the first.</p>}
      {data && data.items.length > 0 && (
        <ul className="list">
          {data.items.map((r) => {
            const title = `Round #${r.number} (archive)`;
            return (
              <li key={r.id} className="panel list__item">
                <div>
                  <h3>ROUND #{r.number}</h3>
                  <p className="muted">
                    {formatDate(r.round_date)} · {r.prompt_count} prompts
                  </p>
                </div>
                {r.finished && r.play_id ? (
                  <PixelButton variant="chip" to={`/results/${r.play_id}`}>
                    ✓ VERDICT
                  </PixelButton>
                ) : r.play_id ? (
                  <PixelButton variant="chip" to={`/play/${r.play_id}`}>
                    RESUME
                  </PixelButton>
                ) : (
                  <PixelButton variant="chip" disabled={!!busy} onClick={() => start(`r${r.id}`, title, () => api.startRound(r.id))}>
                    {busy === `r${r.id}` ? "…" : "PLAY ▶"}
                  </PixelButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {data && pages > 1 && (
        <nav className="pager" aria-label="Archive pages">
          <PixelButton variant="chip" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            ◀ NEWER
          </PixelButton>
          <span>
            {page} / {pages}
          </span>
          <PixelButton variant="chip" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            OLDER ▶
          </PixelButton>
        </nav>
      )}
    </main>
  );
}
