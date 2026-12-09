import { useEffect, useState } from "react";
import { isApiError } from "../api/client";
import { api } from "../api/endpoints";
import type { Logbook, RoundOut } from "../api/types";
import { ChamberScene } from "../components/ChamberScene";
import { HowToPlayList } from "../components/HowToPlay";
import { Loading } from "../components/Loading";
import { PixelButton } from "../components/PixelButton";
import { Title } from "../components/Title";
import { activePlay, type ActivePlay } from "../game/progress";
import { useStartPlay } from "../game/useStartPlay";

type TodayState = { status: "loading" } | { status: "ok"; round: RoundOut } | { status: "recess" } | { status: "error"; message: string };

export function Home() {
  const [today, setToday] = useState<TodayState>({ status: "loading" });
  const [logbook, setLogbook] = useState<Logbook | null>(null);
  const [resumable, setResumable] = useState<ActivePlay | null>(() => activePlay());
  const { start, busy, error } = useStartPlay();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setToday({ status: "loading" });
    api.today().then(
      (round) => live && setToday({ status: "ok", round }),
      (e) => {
        if (!live) return;
        if (isApiError(e, "no_round")) setToday({ status: "recess" });
        else setToday({ status: "error", message: e instanceof Error ? e.message : "The house could not be reached." });
      },
    );
    api.logbook().then((l) => live && setLogbook(l), () => undefined);
    setResumable(activePlay());
    return () => {
      live = false;
    };
  }, [attempt]);

  if (today.status === "loading") return <Loading />;

  const round = today.status === "ok" ? today.round : null;
  const title = round?.number != null ? `Round #${round.number}` : "Today's round";

  let main;
  if (today.status === "recess") {
    main = (
      <div className="panel" role="status">
        <p className="panel__title">INTERMISSION</p>
        <p>The house is in recess. There's no round today. Try a pack or an unlimited round instead.</p>
      </div>
    );
  } else if (today.status === "error") {
    main = (
      <div className="panel panel--error" role="alert">
        <p className="panel__title">POINT OF ORDER</p>
        <p>{today.message}</p>
        <PixelButton onClick={() => setAttempt((a) => a + 1)}>TRY AGAIN</PixelButton>
      </div>
    );
  } else if (round?.finished && round.play_id) {
    main = <PixelButton to={`/results/${round.play_id}`}>▶ SEE TODAY'S VERDICT ◀</PixelButton>;
  } else if (round?.play_id) {
    main = <PixelButton to={`/play/${round.play_id}`}>▶ RESUME ROUND ◀</PixelButton>;
  } else if (round) {
    main = (
      <PixelButton disabled={!!busy} onClick={() => start("daily", title, () => api.startRound(round.id), { isToday: true })}>
        {busy === "daily" ? "OPENING THE FLOOR…" : "▶ TAKE THE FLOOR ◀"}
      </PixelButton>
    );
  }

  return (
    <div className="home">
      <ChamberScene />
      <header className="home__head">
        <Title />
        <p className="tagline">7 prompts · 25 seconds · rarer arguments carry the house</p>
      </header>

      <section className="home__body">
        {main}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {logbook && logbook.rounds_played > 0 && (
          <p className="home__strip">
            <span>
              🔥 <b>{logbook.current_streak}</b> streak
            </span>
            <span>
              best <b>{logbook.best_points}</b>
            </span>
          </p>
        )}
        <div className="home__chips">
          {resumable && (
            <PixelButton variant="chip" to={`/play/${resumable.playId}`}>
              ▸ RESUME {resumable.title}
            </PixelButton>
          )}
          <PixelButton variant="chip" to="/archive">
            ARCHIVE ⟲
          </PixelButton>
          <PixelButton variant="chip" to="/packs">
            PACKS
          </PixelButton>
          <PixelButton
            variant="chip"
            disabled={!!busy}
            onClick={() => start("unlimited", "Unlimited", api.startUnlimited, { remember: true })}
          >
            {busy === "unlimited" ? "…" : "UNLIMITED ∞"}
          </PixelButton>
        </div>
        <details className="howto">
          <summary>HOW TO PLAY</summary>
          <HowToPlayList />
        </details>
      </section>

      {round?.number != null && <p className="round-no">ROUND #{round.number}</p>}
    </div>
  );
}
