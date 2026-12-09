import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { isApiError } from "../api/client";
import { api } from "../api/endpoints";
import type { PlayResults, PromptResult } from "../api/types";
import { ErrorPanel } from "../components/ErrorPanel";
import { Loading } from "../components/Loading";
import { PixelButton } from "../components/PixelButton";
import { ClimbLog } from "../components/ClimbLog";
import { HouseChart } from "../components/HouseChart";
import { PixelFlame } from "../components/PixelFlame";
import { RarityStrip } from "../components/RarityStrip";
import { TierIcon } from "../components/TierIcon";
import { TierLegend } from "../components/TierLegend";
import { TopAnswers } from "../components/TopAnswers";
import { maxPoints, tierInfo } from "../game/tiers";

export function shareMessage(results: PlayResults, origin: string): string {
  return `${results.share_text}\n${origin}`;
}

const MISS_LABEL: Record<string, string> = { passed: "passed", timed_out: "out of time", pending: "no answer" };

function BoardRow({ p }: { p: PromptResult }) {
  const [open, setOpen] = useState(false);
  const answered = p.outcome === "answered" && !!p.tier;
  const t = tierInfo(answered ? p.tier : null);
  const others = Math.max(0, p.your_count - 1);
  const houseSaid = p.top_answers[0]?.answer;
  const panelId = `board-${p.position}`;
  return (
    <li className={open ? "board__item is-open" : "board__item"} style={{ ["--tier" as string]: t.color }}>
      <button type="button" className="board__row" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
        <span className="board__pos">{p.position}</span>
        <TierIcon tier={answered ? p.tier : null} size={18} />
        <span className="board__main">
          <span className="board__prompt">{p.text}</span>
          {answered ? (
            <span className="board__answer">{p.your_answer}</span>
          ) : (
            <span className="board__answer is-miss">— {MISS_LABEL[p.outcome] ?? "no answer"}</span>
          )}
          {(answered || houseSaid) && (
            <span className="board__sub">
              {answered
                ? others === 0
                  ? "Nobody else gave this"
                  : `${others} other${others === 1 ? "" : "s"} gave this`
                : `The house said: ${houseSaid}`}
            </span>
          )}
        </span>
        <span className="board__pts">+{p.points}</span>
        <span className="board__chev" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open && (
        <div className="board__detail" id={panelId}>
          {p.rules_note && <p className="prompt__note">[{p.rules_note}]</p>}
          {answered && <RarityStrip tier={p.tier!} provisional={p.provisional} />}
          {answered && <p className="muted board__share">{Math.round(p.your_share * 100)}% of the house gave this</p>}
          <TopAnswers answers={p.top_answers} yours={answered ? p.your_answer : null} color={answered ? t.color : undefined} />
          {p.total_answers > 0 && <p className="muted board__share">{p.total_answers} {p.total_answers === 1 ? "answer" : "answers"} from the house</p>}
          {p.gem && <p className="gem">★ Gem of the day: {p.gem}</p>}
        </div>
      )}
    </li>
  );
}

export function Results() {
  const { playId = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const passed = (location.state as { results?: PlayResults } | null)?.results;
  const [results, setResults] = useState<PlayResults | null>(passed?.play_id === playId ? passed : null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<{ text: string; ok: boolean; n: number } | null>(null);
  const [attempt, setAttempt] = useState(0);

  // The "copied" stamp fades on its own; a failure stays until the next try.
  useEffect(() => {
    if (!copied?.ok) return;
    const id = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(id);
  }, [copied]);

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
      setCopied((c) => ({ text: "COPIED · NO ANSWERS INCLUDED", ok: true, n: (c?.n ?? 0) + 1 }));
    } catch (e) {
      if ((e as Error)?.name !== "AbortError")
        setCopied((c) => ({ text: "Couldn't copy. Select the text above instead.", ok: false, n: (c?.n ?? 0) + 1 }));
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
        {r.house && <HouseChart house={r.house} total={r.total_points} max={maxPoints(r.prompts.length)} daily={r.round.kind === "daily"} />}
        <ClimbLog prompts={r.prompts} />
        {r.streak ? (
          <p className="streak">
            <PixelFlame /> {r.streak} day streak
          </p>
        ) : null}
        {!r.rescored && <p className="muted" style={{ fontSize: "1rem" }}>Provisional. Final verdict after the day closes.</p>}
        <div className="clipping">
          <p className="clipping__text">{r.share_text}</p>
          <PixelButton onClick={share}>COPY / SHARE</PixelButton>
          <p
            key={copied?.n ?? 0}
            className={copied ? (copied.ok ? "toast" : "toast toast--error") : "sr-only"}
            role="status"
            aria-live="polite"
          >
            {copied?.text ?? ""}
          </p>
        </div>
      </section>

      <section className="panel board-panel" aria-labelledby="board-title">
        <p className="panel__title" id="board-title">
          THE HANSARD <span className="muted">· tap a prompt for the house's answers</span>
        </p>
        <ol className="board">
          {r.prompts.map((p) => (
            <BoardRow key={p.position} p={p} />
          ))}
        </ol>
      </section>

      <TierLegend reached={r.prompts.map((p) => (p.outcome === "answered" ? p.tier : null))} />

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
