import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { isApiError } from "../api/client";
import { api } from "../api/endpoints";
import type { PlayStarted } from "../api/types";
import { rememberActivePlay, saveMeta } from "./progress";

interface StartOptions {
  /** Pack and unlimited plays are remembered so home can offer to resume them. */
  remember?: boolean;
  /** For today's daily, a race can return already_played without a play_id: look it up. */
  isToday?: boolean;
}

export function useStartPlay() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start(key: string, title: string, fn: () => Promise<PlayStarted>, opts: StartOptions = {}) {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      const s = await fn();
      saveMeta(s.play_id, { promptCount: s.round.prompt_count, title });
      if (opts.remember) rememberActivePlay({ playId: s.play_id, title });
      // Replace, so Back from the play doesn't land on a start page (e.g. /unlimited) and start another.
      navigate(`/play/${s.play_id}`, { replace: true });
    } catch (e) {
      if (isApiError(e, "already_played")) {
        let id = e.extra.play_id as string | undefined;
        if (!id && opts.isToday) id = (await api.today().catch(() => null))?.play_id ?? undefined;
        // Results sends an unfinished play on to /play.
        if (id) return navigate(`/results/${id}`);
        setError("You have already played this round.");
      } else if (isApiError(e, "no_prompts")) {
        setError("Nothing in this one is free to play right now. Its prompts may be saved for upcoming daily rounds. Try another.");
      } else if (isApiError(e, "no_round")) {
        setError("The house is in recess today. No round is scheduled.");
      } else {
        setError(e instanceof Error ? e.message : "Could not start the round.");
      }
    } finally {
      setBusy(null);
    }
  }

  return { start, busy, error };
}
