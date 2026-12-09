import { useEffect, useReducer, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/endpoints";
import type { PlayResults } from "../api/types";
import { ErrorPanel } from "../components/ErrorPanel";
import { FuseBar } from "../components/FuseBar";
import { Loading } from "../components/Loading";
import { PixelButton } from "../components/PixelButton";
import { PodiumClimb } from "../components/PodiumClimb";
import { AscentRail } from "../components/AscentRail";
import { AscentScene } from "../components/AscentScene";
import { TellingOff } from "../components/TellingOff";
import { TierStamp } from "../components/TierStamp";
import { initPlay, playReducer } from "../game/playMachine";
import { forgetActivePlay, loadProgress, markResolved, markServing, progressTotal, resumeDecision } from "../game/progress";
import { tickedPoints, tierIndex } from "../game/reveal";
import { maxPoints } from "../game/tiers";
import { ascentProgress } from "../game/ascent";
import { useCountdown } from "../game/useCountdown";

export function Play() {
  const { playId = "" } = useParams();
  return <PlayRound key={playId} playId={playId} />;
}

function PlayRound({ playId }: { playId: string }) {
  const navigate = useNavigate();
  const [state, dispatch] = useReducer(playReducer, playId, (id) => {
    const p = loadProgress(id);
    const promptCount = p?.meta?.promptCount ?? null;
    return initPlay({
      promptCount,
      decision: resumeDecision(p, promptCount ?? undefined),
      known: p?.results ?? {},
      total: progressTotal(p),
    });
  });
  const { phase, attempt } = state;
  const title = loadProgress(playId)?.meta?.title;
  const finalResults = useRef<PlayResults | null>(null);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // The climb to the podium for the prompt just accepted: which step he has reached, and whether he has landed.
  const [climb, setClimb] = useState<{ position: number; step: number; landed: boolean } | null>(null);

  // --- side effects, one per phase -------------------------------------------------------

  const servingPos = phase.kind === "serving" ? phase.position : null;
  useEffect(() => {
    if (servingPos === null) return;
    let live = true;
    markServing(playId, servingPos);
    api.serve(playId, servingPos).then(
      (prompt) => {
        if (!live) return;
        if (prompt.outcome !== "pending") {
          const rec = state.known[servingPos];
          markResolved(playId, servingPos, rec?.tier ?? null, rec?.points ?? 0);
        }
        dispatch({ type: "SERVED", prompt, now: Date.now() });
      },
      (error) => live && dispatch({ type: "ERROR", error }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servingPos, attempt, playId]);

  const pending = phase.kind === "answering" ? phase.pendingSubmit : null;
  const answeringPos = phase.kind === "answering" ? phase.position : null;
  useEffect(() => {
    if (!pending || answeringPos === null) return;
    let live = true;
    api.answer(playId, answeringPos, pending.text, pending.confirmAnswerId).then(
      (result) => live && dispatch({ type: "ANSWER_RESULT", text: pending.text, result }),
      (error) => live && dispatch({ type: "ERROR", error }),
    );
    return () => {
      live = false;
    };
  }, [pending, answeringPos, attempt, playId]);

  const passing = phase.kind === "answering" && phase.passing;
  useEffect(() => {
    if (!passing || answeringPos === null) return;
    let live = true;
    api.pass(playId, answeringPos).then(
      (r) => live && dispatch({ type: "PASS_RESULT", outcome: r.outcome }),
      (error) => live && dispatch({ type: "ERROR", error }),
    );
    return () => {
      live = false;
    };
  }, [passing, answeringPos, attempt, playId]);

  const resolvedPos = phase.kind === "resolved" ? phase.position : null;
  useEffect(() => {
    if (phase.kind !== "resolved") return;
    markResolved(playId, phase.position, phase.result.tier, phase.result.points);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedPos, playId]);

  const finishing = phase.kind === "finishing";
  useEffect(() => {
    if (!finishing) return;
    let live = true;
    api.finish(playId).then(
      (results) => {
        if (!live) return;
        finalResults.current = results;
        forgetActivePlay(playId);
        dispatch({ type: "FINISHED" });
      },
      (error) => live && dispatch({ type: "ERROR", error }),
    );
    return () => {
      live = false;
    };
  }, [finishing, attempt, playId]);

  useEffect(() => {
    if (phase.kind === "gone") forgetActivePlay(playId);
  }, [phase.kind, playId]);

  useEffect(() => {
    if (phase.kind !== "toResults") return;
    forgetActivePlay(playId);
    navigate(`/results/${playId}`, { replace: true, state: finalResults.current ? { results: finalResults.current } : undefined });
  }, [phase.kind, playId, navigate]);

  // --- input focus and selection -----------------------------------------------------------

  useEffect(() => {
    if (answeringPos === null) return;
    setText("");
    inputRef.current?.focus();
  }, [answeringPos]);

  const rejectNonce = phase.kind === "answering" && phase.feedback.kind === "rejected" ? phase.feedback.nonce : 0;
  useEffect(() => {
    const input = inputRef.current;
    if (!rejectNonce || !input) return;
    input.focus();
    input.select();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!reduce && input.form?.animate) {
      input.form.animate(
        [{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(-3px)" }, { transform: "translateX(0)" }],
        { duration: 320, easing: "steps(4)" },
      );
    }
  }, [rejectNonce]);

  // A fishing word was typed: clear the box so it isn't simply resubmitted.
  const scoldNonce = phase.kind === "answering" && phase.feedback.kind === "scolded" ? phase.feedback.nonce : 0;
  useEffect(() => {
    if (scoldNonce) setText("");
  }, [scoldNonce]);

  const feedbackKind = phase.kind === "answering" ? phase.feedback.kind : null;
  useEffect(() => {
    if (feedbackKind === "none" && !pending) inputRef.current?.focus();
  }, [feedbackKind, pending]);

  const countdown = useCountdown(
    phase.kind === "answering" ? phase.deadlineMs : null,
    phase.kind === "answering" ? phase.totalSeconds : 25,
    () => dispatch({ type: "EXPIRED", text }),
  );

  // --- render ------------------------------------------------------------------------------

  const climbing =
    phase.kind === "resolved" &&
    phase.reveal &&
    tierIndex(phase.result.tier) >= 0 &&
    !(climb?.position === phase.position && climb.landed);
  let shownTotal = state.total;
  if (climbing) {
    const step = climb?.position === phase.position ? climb.step : 0;
    shownTotal = state.total - phase.result.points + tickedPoints(step, phase.result.points, tierIndex(phase.result.tier));
  }

  const n = state.promptCount;
  const max = maxPoints(n ?? 7);
  const position = "position" in phase ? phase.position : n;
  const bar = (
    <div className="play__bar">
      <span>
        PROMPT {position ?? "?"}/{n ?? "?"}
      </span>
      <span>
        <strong>{shownTotal}</strong> VOTES
      </span>
    </div>
  );
  // The backdrop climbs the house with the votes, and the rail beside it says how far.
  const meter = (
    <>
      <AscentScene progress={ascentProgress(shownTotal, max)} />
      <AscentRail total={shownTotal} max={max} />
    </>
  );

  if (phase.kind === "error") {
    return (
      <main className="page play">
        {bar}
        <ErrorPanel message={phase.message} onRetry={() => dispatch({ type: "RETRY" })} />
        {meter}
      </main>
    );
  }

  if (phase.kind === "gone") {
    return (
      <main className="page">
        <div className="panel panel--error" role="alert" style={{ textAlign: "center" }}>
          <p className="panel__title">OUT OF ORDER</p>
          <p>This round isn't on this device's record. It may belong to another device or browser.</p>
          <PixelButton variant="chip" to="/">
            HOME
          </PixelButton>
        </div>
      </main>
    );
  }

  if (phase.kind === "serving") {
    return (
      <main className="page play">
        {bar}
        <Loading text="THE SPEAKER CALLS…" />
        {meter}
      </main>
    );
  }

  if (phase.kind === "finishing" || phase.kind === "toResults") {
    return (
      <main className="page play">
        {bar}
        <Loading text="THE HOUSE DIVIDES…" />
        {meter}
      </main>
    );
  }

  if (phase.kind === "ready") {
    const first = phase.position === 1 && state.total === 0;
    return (
      <main className="page play">
        {bar}
        <section className="panel ready">
          {title && <p className="panel__title">{title.toUpperCase()}</p>}
          <p className="ready__k">
            PROMPT {phase.position}
            {n ? ` OF\u00a0${n}` : ""}
          </p>
          <p className="muted">{first ? "25 seconds on the clock. Rarer answers win more votes." : "Ready?"}</p>
          {phase.notice && <p className="notice">{phase.notice}</p>}
          <PixelButton autoFocus onClick={() => dispatch({ type: "NEXT" })}>
            {first ? "▶ TAKE THE FLOOR" : "▶ NEXT"}
          </PixelButton>
        </section>
        {meter}
      </main>
    );
  }

  if (phase.kind === "resolved") {
    const last = n !== null && phase.position >= n;
    return (
      <main className="page play">
        {bar}
        {phase.prompt && <p className="prompt muted">{phase.prompt.text}</p>}
        {climbing && phase.result.tier ? (
          <PodiumClimb
            key={phase.position}
            answer={phase.result.answer ?? ""}
            tier={phase.result.tier}
            onProgress={(step) =>
              setClimb((c) => (c?.position === phase.position && c.landed ? c : { position: phase.position, step, landed: false }))
            }
            onDone={() => setClimb({ position: phase.position, step: 0, landed: true })}
          />
        ) : (
          <>
            <TierStamp result={phase.result} />
            <div className="row">
              <PixelButton autoFocus onClick={() => dispatch({ type: "NEXT" })}>
                {last ? "▶ CALL THE VOTE" : `▶ PROMPT ${phase.position + 1}${n ? `/${n}` : ""}`}
              </PixelButton>
            </div>
          </>
        )}
        {meter}
      </main>
    );
  }

  // answering
  const { prompt, feedback, submitting } = phase;
  const locked = phase.passing || countdown.expired;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!locked) dispatch({ type: "SUBMIT", text });
  };

  // YES takes focus so Enter confirms. Typing a letter instead declines and carries on in the
  // answer box: moving focus during keydown lets the keystroke land there.
  const onSuggestKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const typing = (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) || e.key === "Backspace";
    if (!typing && e.key !== "Escape") return;
    if (e.key === "Escape") e.preventDefault();
    inputRef.current?.focus();
    dispatch({ type: "DECLINE" });
  };

  return (
    <main className="page play">
      {bar}
      <h2 className="prompt" style={{ margin: 0, fontWeight: "normal" }}>
        {prompt.text}
        {prompt.rules_note && <span className="prompt__note">[{prompt.rules_note}]</span>}
      </h2>
      <FuseBar fraction={countdown.fraction} secondsLeft={countdown.secondsLeft} urgent={countdown.urgent} />

      {feedback.kind === "scolded" ? (
        <TellingOff word={feedback.word} nonce={feedback.nonce} onDismiss={() => dispatch({ type: "DISMISS" })} />
      ) : (
        <>
          <form
            className={feedback.kind === "rejected" ? "answer is-rejected" : "answer"}
            onSubmit={onSubmit}
          >
            <label htmlFor="answer" className="sr-only">
              Your answer
            </label>
            <input
              id="answer"
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={200}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="send"
              placeholder={locked ? "Time." : "Type an answer…"}
              disabled={locked}
              readOnly={submitting}
              autoFocus
            />
            <PixelButton type="submit" disabled={locked || submitting || !text.trim()}>
              ⏎
            </PixelButton>
          </form>

          {feedback.kind === "suggestion" ? (
            <div className="suggest" role="status" onKeyDown={onSuggestKey}>
              <span>
                Did you mean <b>{feedback.suggestion}</b>?
              </span>
              <PixelButton
                variant="yes"
                autoFocus
                disabled={submitting || locked}
                onKeyDown={(e) => e.repeat && e.key === "Enter" && e.preventDefault()}
                onClick={() => dispatch({ type: "CONFIRM" })}
              >
                YES
              </PixelButton>
              <PixelButton variant="no" disabled={submitting || locked} onClick={() => dispatch({ type: "DECLINE" })}>
                NO
              </PixelButton>
            </div>
          ) : (
            <p className="feedback" role="status" aria-live="polite">
              {feedback.kind === "rejected" ? "Not on the list. Keep going." : locked ? "Time. The floor yields." : " "}
            </p>
          )}
        </>
      )}

      <div className="row">
        <PixelButton variant="ghost" disabled={locked || submitting} onClick={() => dispatch({ type: "PASS" })}>
          PASS
        </PixelButton>
      </div>
      {meter}
    </main>
  );
}
