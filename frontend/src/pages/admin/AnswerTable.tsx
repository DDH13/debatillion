import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminApi } from "../../api/admin";
import type { AdminAnswer, AdminAnswerIn } from "../../api/types";
import { Button } from "./Button";
import { useFail } from "./context";

interface Props {
  promptId: number;
  /** Accepted answers to the prompt, for each answer's share. */
  responses: number;
  answers: AdminAnswer[];
  onAnswersChange: (update: (answers: AdminAnswer[]) => AdminAnswer[]) => void;
}

/** "85" when the prompt's answers have fixed points, otherwise "" (by popularity). */
export const defaultPointsFor = (answers: AdminAnswer[]) => (answers.some((a) => a.points !== null) ? "85" : "");

export function AnswerTable({ promptId, responses, answers, onAnswersChange }: Props) {
  // New answers follow the prompt: fixed points if any answer has them, otherwise popularity.
  const defaultPoints = defaultPointsFor(answers);
  const [byPlayers, setByPlayers] = useState(false);
  const shown = byPlayers ? [...answers].sort((a, b) => b.count - a.count) : answers;
  return (
    <div className="adm-card">
      <div className="adm-card__head">
        <h2 className="adm-h2">
          Answers <span className="adm-count">{answers.length}</span>
        </h2>
      </div>
      <p className="adm-muted adm-hint">
        <strong>Points</strong> are fixed: the answer always scores them. <strong>Players</strong> shows how many gave
        the answer; once the prompt has enough answers, “players say” suggests the tier its popularity would earn, and
        Use copies it into Points. <strong>Score</strong> only matters for answers scored by popularity.
      </p>
      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              <th scope="col">Answer</th>
              <th scope="col" className="adm-num" aria-sort={byPlayers ? "descending" : "none"}>
                <button
                  type="button"
                  className="adm-sort"
                  onClick={() => setByPlayers((v) => !v)}
                  title={byPlayers ? "Back to the prompt's order" : "Most given first"}
                >
                  Players {byPlayers ? "↓" : "↕"}
                </button>
              </th>
              <th scope="col" title="Fixed points the answer always scores">
                Points
              </th>
              <th scope="col" className="adm-num" title="Starting popularity, used only when scored by popularity">
                Score
              </th>
              <th scope="col" title="The curator's pick, shown on the results screen">
                Gem
              </th>
              <th scope="col">Trivia</th>
              <th scope="col" title="Other spellings that also match, comma-separated">
                Aliases
              </th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <AnswerRow
                key={a.id}
                answer={a}
                responses={responses}
                onSaved={(saved) => onAnswersChange((list) => list.map((x) => (x.id === saved.id ? saved : x)))}
                onDeleted={() => onAnswersChange((list) => list.filter((x) => x.id !== a.id))}
              />
            ))}
            <NewAnswerRow promptId={promptId} defaultPoints={defaultPoints} onCreated={(created) => onAnswersChange((list) => [...list, created])} />
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface Draft {
  display_text: string;
  /** "" scores by popularity. */
  points: string;
  prior_count: string;
  is_gem: boolean;
  trivia: string;
  aliases: string;
}

const emptyDraft = (points: string): Draft => ({
  display_text: "",
  points,
  prior_count: "0",
  is_gem: false,
  trivia: "",
  aliases: "",
});

/** The fixed-points choices, by tier. */
const POINTS_OPTIONS: [string, string][] = [
  ["", "Popularity"],
  ["10", "10 · Stock"],
  ["30", "30 · Fine"],
  ["60", "60 · Rare"],
  ["85", "85 · Esoteric"],
  ["100", "100 · Silver"],
];

function toDraft(a: AdminAnswer): Draft {
  return {
    display_text: a.display_text,
    points: a.points === null ? "" : String(a.points),
    prior_count: String(a.prior_count),
    is_gem: a.is_gem,
    trivia: a.trivia ?? "",
    aliases: a.aliases.join(", "),
  };
}

function splitAliases(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function validScore(raw: string): boolean {
  return /^\d+$/.test(raw.trim());
}

/** Only the fields that differ from the saved answer (all fields for a new one). */
function diff(draft: Draft, saved: AdminAnswer | null): Partial<AdminAnswerIn> {
  const out: Partial<AdminAnswerIn> = {};
  const display = draft.display_text.trim();
  const score = Number(draft.prior_count.trim());
  const points = draft.points === "" ? null : Number(draft.points);
  const trivia = draft.trivia.trim() || null;
  const aliases = splitAliases(draft.aliases);
  if (!saved || display !== saved.display_text) out.display_text = display;
  if (!saved || score !== saved.prior_count) out.prior_count = score;
  if (!saved || points !== saved.points) out.points = points;
  if (!saved || draft.is_gem !== saved.is_gem) out.is_gem = draft.is_gem;
  if (!saved || trivia !== saved.trivia) out.trivia = trivia;
  if (!saved || aliases.join("\u0000") !== saved.aliases.join("\u0000")) out.aliases = aliases;
  return out;
}

const TIER_NAMES: Record<number, string> = {
  10: "Stock Argument",
  30: "Fine Point",
  60: "Rare Rebuttal",
  85: "Esoteric Theory",
  100: "Silver Bullet",
};

function PlayersCell({
  answer,
  responses,
  draft,
  onChange,
  label,
}: {
  answer: AdminAnswer | null;
  responses: number;
  draft: Draft;
  onChange: (d: Draft) => void;
  label: string;
}) {
  if (!answer) return <td className="adm-num adm-muted">—</td>;
  const share = responses > 0 ? Math.round((answer.count / responses) * 100) : 0;
  const suggested = answer.suggested_points;
  return (
    <td className="adm-num adm-players">
      <span>
        {answer.count}
        {answer.count > 0 && <span className="adm-muted"> · {share}%</span>}
      </span>
      {suggested !== null && String(suggested) !== draft.points && (
        <span className="adm-suggest" title={`Its popularity among players gives ${TIER_NAMES[suggested]}`}>
          players say {suggested}
          <button
            type="button"
            className="adm-use"
            aria-label={`Use ${suggested} points for ${label}`}
            onClick={() => onChange({ ...draft, points: String(suggested) })}
          >
            Use
          </button>
        </span>
      )}
    </td>
  );
}

function DraftCells({
  draft,
  onChange,
  label,
  answer = null,
  responses = 0,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  label: string;
  answer?: AdminAnswer | null;
  responses?: number;
}) {
  return (
    <>
      <td className="adm-col-answer">
        <input
          className="adm-input"
          aria-label={`${label} answer`}
          value={draft.display_text}
          maxLength={200}
          onChange={(e) => onChange({ ...draft, display_text: e.target.value })}
        />
      </td>
      <PlayersCell answer={answer} responses={responses} draft={draft} onChange={onChange} label={label} />
      <td className="adm-col-points">
        <select
          className="adm-input"
          aria-label={`${label} points`}
          value={draft.points}
          onChange={(e) => onChange({ ...draft, points: e.target.value })}
        >
          {POINTS_OPTIONS.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </td>
      <td className="adm-num">
        <input
          className="adm-input"
          aria-label={`${label} score`}
          disabled={draft.points !== ""}
          title={draft.points !== "" ? "Not used: this answer has fixed points" : undefined}
          inputMode="numeric"
          value={draft.prior_count}
          aria-invalid={!validScore(draft.prior_count)}
          onChange={(e) => onChange({ ...draft, prior_count: e.target.value })}
        />
      </td>
      <td className="adm-center">
        <input
          type="checkbox"
          aria-label={`${label} gem`}
          checked={draft.is_gem}
          onChange={(e) => onChange({ ...draft, is_gem: e.target.checked })}
        />
      </td>
      <td className="adm-col-trivia">
        <input
          className="adm-input"
          aria-label={`${label} trivia`}
          value={draft.trivia}
          maxLength={1000}
          onChange={(e) => onChange({ ...draft, trivia: e.target.value })}
        />
      </td>
      <td className="adm-col-aliases">
        <input
          className="adm-input"
          aria-label={`${label} aliases`}
          value={draft.aliases}
          placeholder="—"
          onChange={(e) => onChange({ ...draft, aliases: e.target.value })}
        />
      </td>
    </>
  );
}

function ErrorRow({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <tr className="adm-row-error">
      <td colSpan={8} role="alert">
        {message}
      </td>
    </tr>
  );
}

function AnswerRow({
  answer,
  responses,
  onSaved,
  onDeleted,
}: {
  answer: AdminAnswer;
  responses: number;
  onSaved: (a: AdminAnswer) => void;
  onDeleted: () => void;
}) {
  const fail = useFail();
  const [draft, setDraft] = useState(() => toDraft(answer));
  // The answer changed outside this row (e.g. the prompt reloaded):
  // take the new values, unless the row has edits of its own.
  const shownAnswer = useRef(answer);
  useEffect(() => {
    if (shownAnswer.current === answer) return;
    const before = shownAnswer.current;
    shownAnswer.current = answer;
    setDraft((d) => (Object.keys(diff(d, before)).length === 0 ? toDraft(answer) : d));
  }, [answer]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const changes = diff(draft, answer);
  const dirty = Object.keys(changes).length > 0;
  const valid = draft.display_text.trim().length > 0 && validScore(draft.prior_count);
  const label = answer.display_text;

  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!dirty || !valid || busy) return;
    setBusy(true);
    setError(null);
    adminApi
      .updateAnswer(answer.id, changes)
      .then(
        (saved) => {
          shownAnswer.current = saved;
          setDraft(toDraft(saved));
          onSaved(saved);
        },
        (err) => setError(fail(err)),
      )
      .finally(() => setBusy(false));
  };

  const remove = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    setError(null);
    adminApi.deleteAnswer(answer.id).then(onDeleted, (err) => {
      setError(fail(err));
      setBusy(false);
      setConfirmDelete(false);
    });
  };

  return (
    <>
      <tr
        className={dirty ? "is-dirty" : undefined}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") save();
        }}
      >
        <DraftCells draft={draft} onChange={setDraft} label={label} answer={answer} responses={responses} />
        <td>
          <div className="adm-row-actions">
            <Button
              variant={dirty ? "primary" : "secondary"}
              small
              disabled={!dirty || !valid || busy}
              onClick={() => save()}
              aria-label={`Save ${label}`}
            >
              Save
            </Button>
            {dirty && (
              <Button variant="ghost" small onClick={() => setDraft(toDraft(answer))} aria-label={`Undo changes to ${label}`}>
                Undo
              </Button>
            )}
            <Button
              variant={confirmDelete ? "danger" : "ghost"}
              small
              disabled={busy || answer.played}
              title={answer.played ? "Players have given this answer, so it can't be deleted." : undefined}
              onClick={remove}
              onBlur={() => setConfirmDelete(false)}
              aria-label={confirmDelete ? `Really delete ${label}?` : `Delete ${label}`}
            >
              {confirmDelete ? "Confirm" : "Delete"}
            </Button>
          </div>
        </td>
      </tr>
      <ErrorRow message={error} />
    </>
  );
}

function NewAnswerRow({
  promptId,
  defaultPoints,
  onCreated,
}: {
  promptId: number;
  defaultPoints: string;
  onCreated: (a: AdminAnswer) => void;
}) {
  const fail = useFail();
  const [draft, setDraft] = useState(() => emptyDraft(defaultPoints));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = draft.display_text.trim().length > 0 && validScore(draft.prior_count);

  const add = () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    adminApi
      .createAnswer(promptId, diff(draft, null) as AdminAnswerIn)
      .then(
        (created) => {
          setDraft(emptyDraft(defaultPoints));
          onCreated(created);
        },
        (err) => setError(fail(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <>
      <tr
        className="adm-new-row"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") add();
        }}
      >
        <DraftCells draft={draft} onChange={setDraft} label="New" />
        <td>
          <div className="adm-row-actions">
            <Button variant="primary" small disabled={!valid || busy} onClick={add}>
              Add
            </Button>
          </div>
        </td>
      </tr>
      <ErrorRow message={error} />
    </>
  );
}
