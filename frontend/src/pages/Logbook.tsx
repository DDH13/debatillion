import { useEffect, useState } from "react";
import { api } from "../api/endpoints";
import type { Logbook as LogbookData } from "../api/types";
import { ErrorPanel } from "../components/ErrorPanel";
import { Loading } from "../components/Loading";
import { PixelButton } from "../components/PixelButton";

export function Logbook() {
  const [data, setData] = useState<LogbookData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    api.logbook().then(
      (d) => live && setData(d),
      (e) => live && setError(e instanceof Error ? e.message : "Could not load your logbook."),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  return (
    <main className="page">
      <header className="page__head">
        <h2>LOGBOOK</h2>
        <p className="muted">Streaks come from daily rounds played on the day. Totals include every round you finish.</p>
      </header>
      {error && <ErrorPanel message={error} onRetry={() => setAttempt((a) => a + 1)} />}
      {!data && !error && <Loading text="OPENING THE LOGBOOK…" />}
      {data && (
        <>
          <div className="stats">
            <div className="panel stat stat--wide">
              <b>🔥 {data.current_streak}</b>
              <span>CURRENT STREAK</span>
            </div>
            <div className="panel stat">
              <b>{data.best_streak}</b>
              <span>BEST STREAK</span>
            </div>
            <div className="panel stat">
              <b>{data.rounds_played}</b>
              <span>ROUNDS PLAYED</span>
            </div>
            <div className="panel stat">
              <b>{Math.round(data.average_points)}</b>
              <span>AVERAGE VOTES</span>
            </div>
            <div className="panel stat">
              <b>{data.best_points}</b>
              <span>BEST ROUND</span>
            </div>
          </div>
          {data.rounds_played === 0 && (
            <div className="row">
              <PixelButton to="/">▶ TAKE THE FLOOR</PixelButton>
            </div>
          )}
        </>
      )}
    </main>
  );
}
