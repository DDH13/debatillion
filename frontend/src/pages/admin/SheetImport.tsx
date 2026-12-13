import { useState, type FormEvent } from "react";
import { adminApi } from "../../api/admin";
import { isApiError } from "../../api/client";
import type { CsvLineError, SheetApplyRow, SheetPreview } from "../../api/types";
import { Button } from "./Button";
import { useFail } from "./context";

/** Rows per apply request, so a big tab stays inside the Worker's CPU limit. */
const CHUNK = 200;
const ACTION_LABEL = { create: "new", update: "update", unchanged: "same" } as const;

/** Case, spacing and punctuation don't matter when checking row 1 against the prompt. */
const loose = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const linkKey = (promptId: number) => `debatillion.sheetLink.${promptId}`;
function savedLink(promptId: number): string {
  try {
    return localStorage.getItem(linkKey(promptId)) ?? "";
  } catch {
    return "";
  }
}
function saveLink(promptId: number, link: string): void {
  try {
    localStorage.setItem(linkKey(promptId), link);
  } catch {
    /* storage unavailable */
  }
}

/** Fill the prompt's answers from one tab of a Google Sheet: preview, then import. */
export function SheetImport({
  promptId,
  promptText,
  onImported,
}: {
  promptId: number;
  promptText: string;
  onImported: () => void;
}) {
  const fail = useFail();
  const [link, setLink] = useState(() => savedLink(promptId));
  const [preview, setPreview] = useState<SheetPreview | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<CsvLineError[] | null>(null);
  const [done, setDone] = useState<{ message: string; warnings: string[] } | null>(null);

  const load = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!link.trim() || busy) return;
    setBusy("Reading the sheet…");
    setError(null);
    setRowErrors(null);
    setDone(null);
    setPreview(null);
    try {
      const result = await adminApi.previewSheet(promptId, link.trim());
      saveLink(promptId, link.trim());
      setPreview(result);
      setShowAll(false);
    } catch (err) {
      if (isApiError(err, "invalid_sheet") && Array.isArray(err.extra.errors) && err.extra.errors.length) {
        setRowErrors(err.extra.errors as CsvLineError[]);
      }
      setError(fail(err));
    } finally {
      setBusy(null);
    }
  };

  const changes = preview ? preview.created + preview.updated : 0;

  const apply = async () => {
    if (!preview || changes === 0 || busy) return;
    // Every row goes, unchanged ones too: a short-name prompt derives aliases from all of them.
    const rows: SheetApplyRow[] = preview.rows.map((r) => ({
      text: r.existing ?? r.answer,
      points: r.points,
      aliases: r.aliases,
      trivia: r.trivia,
    }));
    const size = preview.short_names ? rows.length : CHUNK;
    setError(null);
    let created = 0;
    const warnings: string[] = [];
    try {
      for (let i = 0; i < rows.length; i += size) {
        setBusy(rows.length > size ? `Importing ${i + 1}–${Math.min(i + size, rows.length)} of ${rows.length}…` : "Importing…");
        const result = await adminApi.applySheet(promptId, rows.slice(i, i + size));
        created += result.answers_created;
        warnings.push(...result.warnings);
      }
      setDone({
        message: `Imported: ${created} new answer${created === 1 ? "" : "s"}, ${preview.updated} updated, ${preview.unchanged} unchanged.`,
        warnings,
      });
      setPreview(null);
      onImported();
    } catch (err) {
      setError(`${fail(err)} Some rows may already be in: preview again to see what's left.`);
    } finally {
      setBusy(null);
    }
  };

  const shown = preview ? (showAll ? preview.rows : preview.rows.filter((r) => r.action !== "unchanged")) : [];
  const otherQuestion = preview && preview.question && loose(preview.question) !== loose(promptText);

  return (
    <div className="adm-card">
      <h2 className="adm-h2">Import answers from a Google Sheet</h2>
      <p className="adm-muted adm-hint">
        Paste the link to the tab with this prompt&apos;s answers (open the tab, then copy the address bar). Row 1 holds
        the question; below it, column A is the answer, B the points (10, 15, 30, 60, 85 or 100; 15 scores 10, blank
        scores 85), C aliases separated by commas, and D trivia. The sheet must be shared as{" "}
        <strong>Anyone with the link can view</strong>. Existing answers are updated and new ones added; nothing is
        deleted.
      </p>
      <form className="adm-sheet-form" onSubmit={load}>
        <input
          className="adm-input"
          type="url"
          aria-label="Google Sheet link"
          placeholder="https://docs.google.com/spreadsheets/d/…/edit?gid=…"
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
        <Button variant="primary" type="submit" disabled={!link.trim() || busy !== null}>
          Preview
        </Button>
      </form>

      {busy && (
        <p className="adm-muted" role="status">
          {busy}
        </p>
      )}
      {error && (
        <div className="adm-alert adm-alert--error" role="alert">
          <p>{error}</p>
          {rowErrors && (
            <ul>
              {rowErrors.map((e, i) => (
                <li key={i}>
                  {e.line > 0 ? `Row ${e.line}: ` : ""}
                  {e.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {done && (
        <div className="adm-alert adm-alert--ok" role="status">
          <p>{done.message}</p>
          {done.warnings.length > 0 && (
            <ul>
              {done.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {preview && (
        <>
          <p>
            Row 1 of the tab: <strong>{preview.question || "(empty)"}</strong>
            {otherQuestion && <span className="adm-warn"> · not this prompt&apos;s text: check it&apos;s the right tab</span>}
          </p>
          <p>
            <strong>{preview.created}</strong> new, <strong>{preview.updated}</strong> updated,{" "}
            <strong>{preview.unchanged}</strong> unchanged.
          </p>
          {preview.warnings.length > 0 && (
            <details className="adm-warnings">
              <summary>
                {preview.warnings.length} note{preview.warnings.length === 1 ? "" : "s"} about the sheet
              </summary>
              <ul>
                {preview.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          )}
          {preview.unchanged > 0 && (
            <label className="adm-check">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
              Show unchanged rows
            </label>
          )}
          {shown.length > 0 && (
            <div className="adm-table-wrap adm-table-wrap--tall">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col" className="adm-num">
                      Row
                    </th>
                    <th scope="col">Answer</th>
                    <th scope="col" className="adm-num">
                      Points
                    </th>
                    <th scope="col">Aliases</th>
                    <th scope="col">Trivia</th>
                    <th scope="col">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.line}>
                      <td className="adm-num adm-muted">{r.line}</td>
                      <td>
                        {r.answer}
                        {r.existing && <span className="adm-muted"> → {r.existing}</span>}
                      </td>
                      <td className="adm-num">{r.points}</td>
                      <td>{r.aliases.length ? r.aliases.join(", ") : <span className="adm-muted">—</span>}</td>
                      <td>{r.trivia ?? <span className="adm-muted">—</span>}</td>
                      <td>
                        <span className={`adm-badge adm-badge--${r.action}`}>{ACTION_LABEL[r.action]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="adm-actions">
            <Button variant="primary" disabled={busy !== null || changes === 0} onClick={() => void apply()}>
              {changes === 0 ? "Nothing to change" : `Import ${changes} change${changes === 1 ? "" : "s"}`}
            </Button>
            <Button variant="ghost" onClick={() => setPreview(null)}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
