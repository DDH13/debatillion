import { useState, type ChangeEvent } from "react";
import { adminApi } from "../../api/admin";
import { isApiError } from "../../api/client";
import type { AnswerCsvResult, CsvLineError } from "../../api/types";
import { Button } from "./Button";
import { useFail } from "./context";

function readText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.readAsText(file);
  });
}

const ACTION_LABEL = { create: "new", update: "update", unchanged: "same" } as const;

export function CsvImport({ promptId, onImported }: { promptId: number; onImported: () => void }) {
  const fail = useFail();
  const [source, setSource] = useState<{ name: string; text: string } | null>(null);
  const [pasted, setPasted] = useState("");
  const [inputKey, setInputKey] = useState(0);
  const [preview, setPreview] = useState<AnswerCsvResult | null>(null);
  const [lineErrors, setLineErrors] = useState<CsvLineError[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setSource(null);
    setPreview(null);
    setLineErrors(null);
    setError(null);
    setInputKey((k) => k + 1);
  };

  const run = async (text: string, dryRun: boolean) => {
    setBusy(true);
    setError(null);
    setLineErrors(null);
    setDone(null);
    try {
      const result = await adminApi.importCsv(promptId, text, dryRun);
      if (dryRun) {
        setPreview(result);
      } else {
        reset();
        setPasted("");
        setDone(`Imported: ${result.created} new, ${result.updated} updated, ${result.unchanged} unchanged.`);
        onImported();
      }
    } catch (e) {
      setPreview(null);
      if (isApiError(e, "invalid_csv") && Array.isArray(e.extra.errors)) setLineErrors(e.extra.errors as CsvLineError[]);
      else setError(fail(e));
    } finally {
      setBusy(false);
    }
  };

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    let text: string;
    try {
      text = await readText(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read the file.");
      return;
    }
    setSource({ name: file.name, text });
    void run(text, true);
  };

  const previewPasted = () => {
    if (!pasted.trim()) return;
    setSource({ name: "pasted text", text: pasted });
    void run(pasted, true);
  };

  const changes = preview ? preview.created + preview.updated : 0;

  return (
    <details className="adm-card adm-collapsible">
      <summary className="adm-h2">Import from a CSV file instead</summary>
      <p className="adm-muted adm-hint">
        One answer per line: <code>answer,score,trivia</code>. Trivia is optional and a header row is fine. Answers
        that already exist (by text or alias) are updated; nothing is deleted. Quote any text that contains commas.
      </p>
      <div className="adm-actions">
        <label className="adm-btn adm-btn--secondary adm-file">
          Choose file…
          <input key={inputKey} type="file" accept=".csv,text/csv,text/plain" className="sr-only" onChange={pick} />
        </label>
        {source && <span className="adm-muted">{source.name}</span>}
      </div>
      <details className="adm-paste">
        <summary>…or paste CSV</summary>
        <textarea
          className="adm-input"
          rows={5}
          aria-label="CSV text"
          placeholder={"Straw man,10,Misrepresenting an argument\nAd hominem,8"}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
        />
        <div className="adm-actions">
          <Button disabled={!pasted.trim() || busy} onClick={previewPasted}>
            Preview CSV
          </Button>
        </div>
      </details>

      {busy && <p className="adm-muted">Reading…</p>}
      {done && (
        <p className="adm-alert adm-alert--ok" role="status">
          {done}
        </p>
      )}
      {error && (
        <p className="adm-alert adm-alert--error" role="alert">
          {error}
        </p>
      )}
      {lineErrors && (
        <div className="adm-alert adm-alert--error" role="alert">
          <p>Nothing was imported. Fix these lines and try again:</p>
          <ul>
            {lineErrors.map((e, i) => (
              <li key={i}>
                {e.line > 0 ? `Line ${e.line}: ` : ""}
                {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview && source && (
        <>
          <p>
            Preview: <strong>{preview.created}</strong> new, <strong>{preview.updated}</strong> updated,{" "}
            <strong>{preview.unchanged}</strong> unchanged.
          </p>
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th scope="col" className="adm-num">
                    Line
                  </th>
                  <th scope="col">Answer</th>
                  <th scope="col" className="adm-num">
                    Score
                  </th>
                  <th scope="col">Trivia</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line}>
                    <td className="adm-num adm-muted">{r.line}</td>
                    <td>
                      {r.answer}
                      {r.existing && <span className="adm-muted"> → {r.existing}</span>}
                    </td>
                    <td className="adm-num">{r.score}</td>
                    <td>{r.trivia ?? <span className="adm-muted">—</span>}</td>
                    <td>
                      <span className={`adm-badge adm-badge--${r.action}`}>{ACTION_LABEL[r.action]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="adm-actions">
            <Button variant="primary" disabled={busy || changes === 0} onClick={() => void run(source.text, false)}>
              {changes === 0 ? "Nothing to change" : `Import ${changes} change${changes === 1 ? "" : "s"}`}
            </Button>
            <Button variant="ghost" onClick={reset}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </details>
  );
}
