import { useCallback, useEffect, useState } from "react";
import { adminApi } from "../../api/admin";
import { isApiError } from "../../api/client";
import type { AdminAnswer, AdminPrompt, AdminPromptIn } from "../../api/types";
import { AnswerTable } from "./AnswerTable";
import { Button } from "./Button";
import { CsvImport } from "./CsvImport";
import { SheetImport } from "./SheetImport";
import { useFail } from "./context";
import { EMPTY_PROMPT, PromptForm } from "./PromptForm";

export function NewPrompt({
  onCreated,
  onCancel,
}: {
  onCreated: (id: number) => void;
  onCancel: () => void;
}) {
  const fail = useFail();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = (fields: Partial<AdminPromptIn>) => {
    setBusy(true);
    setError(null);
    adminApi.createPrompt({ ...EMPTY_PROMPT, ...fields, text: fields.text ?? "" }).then(
      (p) => onCreated(p.id),
      (e) => {
        setError(fail(e));
        setBusy(false);
      },
    );
  };

  return (
    <div className="adm-card">
      <h2 className="adm-h2">New prompt</h2>
      <p className="adm-muted adm-hint">Save the prompt first, then add answers by hand or from a CSV.</p>
      {error && (
        <p className="adm-alert adm-alert--error" role="alert">
          {error}
        </p>
      )}
      <PromptForm initial={EMPTY_PROMPT} busy={busy} submitLabel="Create" onSubmit={create}>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </PromptForm>
    </div>
  );
}

interface Props {
  id: number;
  /** The prompt or its answers changed: refresh the list. */
  onChanged: () => void;
  onDeleted: () => void;
}

export function PromptDetail({ id, onChanged, onDeleted }: Props) {
  const fail = useFail();
  const [prompt, setPrompt] = useState<AdminPrompt | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(
    () =>
      adminApi.prompt(id).then(
        (p) => {
          setPrompt(p);
          setLoadError(null);
        },
        (e) => setLoadError(fail(e)),
      ),
    [id, fail],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const save = (changes: Partial<AdminPromptIn>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    adminApi
      .updatePrompt(id, changes)
      .then(
        (p) => {
          setPrompt(p);
          setFormKey((k) => k + 1);
          setNotice("Saved.");
          onChanged();
        },
        (e) => setError(fail(e)),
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
    adminApi.deletePrompt(id).then(onDeleted, (e) => {
      setConfirmDelete(false);
      setBusy(false);
      if (isApiError(e, "prompt_in_use")) {
        setError(e.detail);
        void load();
      } else setError(fail(e));
    });
  };

  const setAnswers = (update: (answers: AdminAnswer[]) => AdminAnswer[]) => {
    setPrompt((p) => (p ? { ...p, answers: update(p.answers) } : p));
    onChanged();
  };

  if (loadError) {
    return (
      <div className="adm-card" role="alert">
        <h2 className="adm-h2">Couldn't load this prompt</h2>
        <p className="adm-alert adm-alert--error">{loadError}</p>
        <div className="adm-actions">
          <Button onClick={() => void load()}>Try again</Button>
        </div>
      </div>
    );
  }
  if (!prompt) return <div className="adm-card adm-muted">Loading…</div>;

  const needed = prompt.min_sample - prompt.responses;
  return (
    <>
      <div className="adm-card">
        <div className="adm-card__head">
          <h2 className="adm-h2">Prompt #{prompt.id}</h2>
          {prompt.played && (
            <span className="adm-badge" title="Scheduled in a round or answered by players">
              in use
            </span>
          )}
        </div>
        <dl className="adm-stats" aria-label="Player activity">
          <div>
            <dt>Answered</dt>
            <dd>{prompt.responses}</dd>
          </div>
          <div>
            <dt>Passed</dt>
            <dd>{prompt.passes}</dd>
          </div>
          <div>
            <dt>Timed out</dt>
            <dd>{prompt.timeouts}</dd>
          </div>
          {needed > 0 && (
            <p className="adm-muted adm-stats__note">
              “Players say” suggestions appear after {needed} more answer{needed === 1 ? "" : "s"}.
            </p>
          )}
        </dl>
        {error && (
          <p className="adm-alert adm-alert--error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="adm-alert adm-alert--ok" role="status">
            {notice}
          </p>
        )}
        <PromptForm key={formKey} initial={prompt} busy={busy} submitLabel="Save" onSubmit={save}>
          {prompt.status !== "retired" && (
            <Button disabled={busy} onClick={() => save({ status: "retired" })}>
              Retire
            </Button>
          )}
          <Button
            variant="danger"
            disabled={busy || prompt.played}
            title={prompt.played ? "Scheduled or played prompts can't be deleted. Retire it instead." : undefined}
            onClick={remove}
            onBlur={() => setConfirmDelete(false)}
          >
            {confirmDelete ? "Confirm delete" : "Delete"}
          </Button>
        </PromptForm>
      </div>
      <SheetImport
        promptId={prompt.id}
        promptText={prompt.text}
        onImported={() => {
          void load();
          onChanged();
        }}
      />
      <AnswerTable
        promptId={prompt.id}
        responses={prompt.responses}
        answers={prompt.answers}
        onAnswersChange={setAnswers}
      />
      <CsvImport
        promptId={prompt.id}
        onImported={() => {
          void load();
          onChanged();
        }}
      />
    </>
  );
}
