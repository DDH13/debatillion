import { useCallback, useEffect, useState } from "react";
import { adminApi } from "../../api/admin";
import { isApiError } from "../../api/client";
import type { AdminAnswer, AdminPrompt, AdminPromptIn } from "../../api/types";
import { Loading } from "../../components/Loading";
import { PixelButton } from "../../components/PixelButton";
import { AnswerTable } from "./AnswerTable";
import { CsvImport } from "./CsvImport";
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
    <div className="panel">
      <p className="panel__title">NEW PROMPT</p>
      <p className="muted admin__hint">Save the prompt first, then add answers by hand or from a CSV.</p>
      {error && (
        <p className="admin__error" role="alert">
          {error}
        </p>
      )}
      <PromptForm initial={EMPTY_PROMPT} busy={busy} submitLabel="CREATE" onSubmit={create}>
        <PixelButton variant="ghost" onClick={onCancel}>
          CANCEL
        </PixelButton>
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
      <div className="panel panel--error" role="alert">
        <p className="panel__title">POINT OF ORDER</p>
        <p>{loadError}</p>
        <div className="row">
          <PixelButton variant="chip" onClick={() => void load()}>
            TRY AGAIN
          </PixelButton>
        </div>
      </div>
    );
  }
  if (!prompt) return <Loading text="FETCHING THE MOTION…" />;

  return (
    <>
      <div className="panel">
        <div className="admin__panel-head">
          <p className="panel__title">PROMPT #{prompt.id}</p>
          {prompt.played && (
            <span className="tag" title="Scheduled in a round or answered by players">
              in use
            </span>
          )}
        </div>
        <p className="admin__stats" aria-label="Player activity">
          <span>
            <b>{prompt.responses}</b> answered
          </span>
          <span>
            <b>{prompt.passes}</b> passed
          </span>
          <span>
            <b>{prompt.timeouts}</b> timed out
          </span>
          {prompt.responses < prompt.min_sample && (
            <span className="muted">
              “players say” needs {prompt.min_sample - prompt.responses} more answer
              {prompt.min_sample - prompt.responses === 1 ? "" : "s"}
            </span>
          )}
        </p>
        {error && (
          <p className="admin__error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="admin__ok" role="status">
            {notice}
          </p>
        )}
        <PromptForm key={formKey} initial={prompt} busy={busy} submitLabel="SAVE" onSubmit={save}>
          {prompt.status !== "retired" && (
            <PixelButton variant="ghost" disabled={busy} onClick={() => save({ status: "retired" })}>
              RETIRE
            </PixelButton>
          )}
          <PixelButton
            variant="ghost"
            className="admin__danger"
            disabled={busy || prompt.played}
            title={prompt.played ? "Scheduled or played prompts can't be deleted. Retire it instead." : undefined}
            onClick={remove}
            onBlur={() => setConfirmDelete(false)}
          >
            {confirmDelete ? "REALLY DELETE?" : "DELETE"}
          </PixelButton>
        </PromptForm>
      </div>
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
