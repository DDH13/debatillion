import { request } from "./client";
import type {
  AnswerOut,
  ArchivePage,
  Logbook,
  PackOut,
  PassOut,
  PlayResults,
  PlayStarted,
  RoundOut,
  ServedPrompt,
} from "./types";

export const api = {
  today: () => request<RoundOut>("GET", "/rounds/today"),
  archive: (page = 1) => request<ArchivePage>("GET", `/archive?page=${page}`),
  packs: () => request<PackOut[]>("GET", "/packs"),
  logbook: () => request<Logbook>("GET", "/me/logbook"),
  startRound: (roundId: number) => request<PlayStarted>("POST", `/rounds/${roundId}/plays`),
  startPack: (slug: string) => request<PlayStarted>("POST", `/packs/${encodeURIComponent(slug)}/plays`),
  startUnlimited: () => request<PlayStarted>("POST", "/unlimited/plays"),
  serve: (playId: string, pos: number) => request<ServedPrompt>("POST", `/plays/${playId}/prompts/${pos}/serve`),
  answer: (playId: string, pos: number, text: string, confirmAnswerId?: number | null) =>
    request<AnswerOut>(
      "POST",
      `/plays/${playId}/prompts/${pos}/answer`,
      confirmAnswerId != null ? { text, confirm_answer_id: confirmAnswerId } : { text },
    ),
  pass: (playId: string, pos: number) => request<PassOut>("POST", `/plays/${playId}/prompts/${pos}/pass`),
  finish: (playId: string) => request<PlayResults>("POST", `/plays/${playId}/finish`),
  results: (playId: string) => request<PlayResults>("GET", `/plays/${playId}/results`),
};

export type Api = typeof api;
