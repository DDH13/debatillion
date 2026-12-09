import { useState, type FormEvent } from "react";
import { adminApi } from "../../api/admin";
import type { AdminAnswer, AdminAnswerIn } from "../../api/types";
import { PixelButton } from "../../components/PixelButton";
import { useFail } from "./context";

interface Props {
  promptId: number;
  answers: AdminAnswer[];
  onAnswersChange: (update: (answers: AdminAnswer[]) => AdminAnswer[]) => void;
}

export function AnswerTable({ promptId, answers, onAnswersChange }: Props) {
  return (
    <div className="panel">
      <div className="admin__panel-head">
        <p className="panel__title">ANSWERS · {answers.length}</p>
        <p className="muted admin__hint">
          Score is the answer's starting popularity: higher means more common, so fewer points.
        </p>
      </div>
      <div className="admin__table-wrap">
        <table className="admin__table">
          <thead>
            <tr>
              <th scope="col">Answer</th>
              <th scope="col" className="admin__num">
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
            {answers.map((a) => (
              <AnswerRow
                key={a.id}
                answer={a}
                onSaved={(saved) => onAnswersChange((list) => list.map((x) => (x.id === saved.id ? saved : x)))}
                onDeleted={() => onAnswersChange((list) => list.filter((x) => x.id !== a.id))}
              />
            ))}
            <NewAnswerRow promptId={promptId} onCreated={(created) => onAnswersChange((list) => [...list, created])} />
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface Draft {
  display_text: string;
  prior_count: string;
  is_gem: boolean;
  trivia: string;
  aliases: string;
}

const EMPTY_DRAFT: Draft = { display_text: "", prior_count: "0", is_gem: false, trivia: "", aliases: "" };

function toDraft(a: AdminAnswer): Draft {
  return {
    display_text: a.display_text,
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
  const trivia = draft.trivia.trim() || null;
  const aliases = splitAliases(draft.aliases);
  if (!saved || display !== saved.display_text) out.display_text = display;
  if (!saved || score !== saved.prior_count) out.prior_count = score;
  if (!saved || draft.is_gem !== saved.is_gem) out.is_gem = draft.is_gem;
  if (!saved || trivia !== saved.trivia) out.trivia = trivia;
  if (!saved || aliases.join("\u0000") !== saved.aliases.join("\u0000")) out.aliases = aliases;
  return out;
}

function DraftCells({ draft, onChange, label }: { draft: Draft; onChange: (d: Draft) => void; label: string }) {
  return (
    <>
      <td>
        <input
          className="admin__input"
          aria-label={`${label} answer`}
          value={draft.display_text}
          maxLength={200}
          onChange={(e) => onChange({ ...draft, display_text: e.target.value })}
        />
      </td>
      <td className="admin__num">
        <input
          className="admin__input"
          aria-label={`${label} score`}
          inputMode="numeric"
          value={draft.prior_count}
          aria-invalid={!validScore(draft.prior_count)}
          onChange={(e) => onChange({ ...draft, prior_count: e.target.value })}
        />
      </td>
      <td className="admin__center">
        <input
          type="checkbox"
          aria-label={`${label} gem`}
          checked={draft.is_gem}
          onChange={(e) => onChange({ ...draft, is_gem: e.target.checked })}
        />
      </td>
      <td>
        <input
          className="admin__input"
          aria-label={`${label} trivia`}
          value={draft.trivia}
          maxLength={1000}
          onChange={(e) => onChange({ ...draft, trivia: e.target.value })}
        />
      </td>
      <td>
        <input
          className="admin__input"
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
    <tr className="admin__row-error">
      <td colSpan={6} role="alert">
        {message}
      </td>
    </tr>
  );
}

function AnswerRow({
  answer,
  onSaved,
  onDeleted,
}: {
  answer: AdminAnswer;
  onSaved: (a: AdminAnswer) => void;
  onDeleted: () => void;
}) {
  const fail = useFail();
  const [draft, setDraft] = useState(() => toDraft(answer));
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
        <DraftCells draft={draft} onChange={setDraft} label={label} />
        <td>
          <div className="admin__row-actions">
          <PixelButton variant="chip" disabled={!dirty || !valid || busy} onClick={() => save()} aria-label={`Save ${label}`}>
            SAVE
          </PixelButton>
          {dirty && (
            <PixelButton variant="ghost" onClick={() => setDraft(toDraft(answer))} aria-label={`Undo changes to ${label}`}>
              ↺
            </PixelButton>
          )}
          <PixelButton
            variant="ghost"
            className="admin__danger"
            disabled={busy || answer.played}
            title={answer.played ? "Players have given this answer, so it can't be deleted." : undefined}
            onClick={remove}
            onBlur={() => setConfirmDelete(false)}
            aria-label={confirmDelete ? `Really delete ${label}?` : `Delete ${label}`}
          >
            {confirmDelete ? "SURE?" : "✕"}
          </PixelButton>
        </div>
        </td>
      </tr>
      <ErrorRow message={error} />
    </>
  );
}

function NewAnswerRow({ promptId, onCreated }: { promptId: number; onCreated: (a: AdminAnswer) => void }) {
  const fail = useFail();
  const [draft, setDraft] = useState(EMPTY_DRAFT);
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
          setDraft(EMPTY_DRAFT);
          onCreated(created);
        },
        (err) => setError(fail(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <>
      <tr
        className="admin__new-row"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") add();
        }}
      >
        <DraftCells draft={draft} onChange={setDraft} label="New" />
        <td>
          <div className="admin__row-actions">
          <PixelButton variant="chip" disabled={!valid || busy} onClick={add}>
            + ADD
          </PixelButton>
        </div>
        </td>
      </tr>
      <ErrorRow message={error} />
    </>
  );
}
