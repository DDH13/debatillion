import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { isApiError } from "../api/client";
import { api } from "../api/endpoints";
import type { PlayResults, PromptResult } from "../api/types";
import { ErrorPanel } from "../components/ErrorPanel";
import { Loading } from "../components/Loading";
import { PixelButton } from "../components/PixelButton";
import { ShareGrid } from "../components/ShareGrid";
import { TopAnswers } from "../components/TopAnswers";
import { tierInfo } from "../game/tiers";

export function shareMessage(results: PlayResults, origin: string): string {
  return `${results.share_text}\n${origin}`;
}

const MISS_LABEL: Record<string, string> = { passed: "passed", timed_out: "out of time", pending: "no answer" };

function PromptCard({ p }: { p: PromptResult }) {
  const t = tierInfo(p.tier);
  const answered = p.outcome === "answered" && p.tier;
  return (
    <article className="panel card">
      <div className="card__head">
        <span>PROMPT {p.position}</span>
        <span>+{p.points}</span>
      </div>
      <p className="card__prompt">
        {p.text}
        {p.rules_note && <span className="prompt__note">[{p.rules_note}]</span>}
      </p>
      <div className="card__yours">
        {answered ? (
          <>
            <span>“{p.your_answer}”</span>
            <span className="badge" style={{ color: t.color }}>
              {t.label.toUpperCase()}
              {p.provisional ? " ?" : ""}
            </span>
            <span className="muted">{Math.round(p.your_share * 100)}% gave this</span>
          </>
        ) : (
          <span className="muted">— {MISS_LABEL[p.outcome] ?? "no answer"}</span>
        )}
      </div>
      <TopAnswers answers={p.top_answers} yours={answered ? p.your_answer : null} />
      {p.total_answers > 0 && <p className="muted" style={{ fontSize: "1rem" }}>{p.total_answers} answers from the house</p>}
      {p.gem && <p className="gem">★ Gem of the day: {p.gem}</p>}
    </article>
  );
}

export function Results() {
  const { playId = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const passed = (location.state as { results?: PlayResults } | null)?.results;
  const [results, setResults] = useState<PlayResults | null>(passed?.play_id === playId ? passed : null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (results) return;
    let live = true;
    api.results(playId).then(
      (r) => live && setResults(r),
      (e) => {
        if (!live) return;
        if (isApiError(e, "not_finished")) navigate(`/play/${playId}`, { replace: true });
        else if (isApiError(e, "not_found")) setError("That round isn't on this device's record.");
        else setError(e instanceof Error ? e.message : "Could not load the verdict.");
      },
    );
    return () => {
      live = false;
    };
  }, [playId, results, navigate, attempt]);

  if (error) {
    return (
      <main className="page">
        <ErrorPanel
          message={error}
          onRetry={() => {
            setError(null);
            setAttempt((a) => a + 1);
          }}
        />
      </main>
    );
  }
  if (!results) return <Loading text="COUNTING THE VOTES…" />;

  const r = results;
  const share = async () => {
    const text = shareMessage(r, window.location.origin);
    try {
      if (navigator.share && window.matchMedia?.("(pointer: coarse)").matches) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied("Copied. No answers included.");
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setCopied("Couldn't copy. Select the text above instead.");
    }
  };

  const label =
    r.round.kind === "daily" ? `ROUND #${r.round.number}` : r.round.kind === "pack" ? "PACK ROUND" : "UNLIMITED ROUND";

  return (
    <main className="page">
      <section className="page__head verdict panel">
        <p className="panel__title">THE VERDICT · {label}</p>
        <p className="verdict__total">
          {r.total_points} <small>VOTES</small>
        </p>
        <ShareGrid tiers={r.prompts.map((p) => (p.outcome === "answered" ? p.tier : null))} count={r.prompts.length} />
        {r.streak ? <p className="streak">🔥 {r.streak} day streak</p> : null}
        {!r.rescored && <p className="muted" style={{ fontSize: "1rem" }}>Provisional. Final verdict after the day closes.</p>}
        <PixelButton onClick={share}>COPY / SHARE</PixelButton>
        <p className="muted" role="status" aria-live="polite" style={{ fontSize: "1rem" }}>
          {copied ?? r.share_text}
        </p>
      </section>

      {r.prompts.map((p) => (
        <PromptCard key={p.position} p={p} />
      ))}

      <div className="row">
        <PixelButton variant="chip" to="/">
          HOME
        </PixelButton>
        <PixelButton variant="chip" to="/archive">
          ARCHIVE ⟲
        </PixelButton>
        <PixelButton variant="chip" to="/logbook">
          LOGBOOK
        </PixelButton>
      </div>
      <p className="muted" style={{ textAlign: "center", fontSize: "1rem" }}>
        <Link to="/packs">Try a pack</Link> while the house votes.
      </p>
    </main>
  );
}
