import { useEffect, useState } from "react";
import { adminApi } from "../../api/admin";
import type { AdminPromptSummary, PromptStatus } from "../../api/types";
import { PixelButton } from "../../components/PixelButton";
import { useFail } from "./context";

type Sort = "id" | "responses" | "skipped";

const SORTS: [Sort, string][] = [
  ["id", "Prompt order"],
  ["responses", "Most answered"],
  ["skipped", "Most passed or timed out"],
];

const sortKey: Record<Sort, (r: AdminPromptSummary) => number> = {
  id: (r) => -r.id,
  responses: (r) => r.responses,
  skipped: (r) => r.passes + r.timeouts,
};

interface Props {
  selected: string | null;
  version: number;
  onSelect: (id: number | "new") => void;
}

export function PromptList({ selected, version, onSelect }: Props) {
  const fail = useFail();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<PromptStatus | "">("");
  const [sort, setSort] = useState<Sort>("id");
  const [rows, setRows] = useState<AdminPromptSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let live = true;
    setError(null);
    adminApi.prompts({ q: query, status }).then(
      (r) => live && setRows(r),
      (e) => live && setError(fail(e)),
    );
    return () => {
      live = false;
    };
  }, [query, status, version, fail]);

  return (
    <aside className="panel admin__side" aria-label="Prompts">
      <div className="admin__side-head">
        <p className="panel__title">PROMPTS{rows ? ` · ${rows.length}` : ""}</p>
        <PixelButton variant="chip" onClick={() => onSelect("new")} aria-pressed={selected === "new"}>
          + NEW
        </PixelButton>
      </div>
      <input
        type="search"
        className="admin__input"
        placeholder="Search prompts…"
        aria-label="Search prompts"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="admin__filters">
        <select
          className="admin__input"
          aria-label="Status filter"
          value={status}
          onChange={(e) => setStatus(e.target.value as PromptStatus | "")}
        >
          <option value="">Any status</option>
          <option value="approved">Approved</option>
          <option value="draft">Draft</option>
          <option value="retired">Retired</option>
        </select>
        <select className="admin__input" aria-label="Sort prompts" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          {SORTS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p className="admin__error" role="alert">
          {error}
        </p>
      )}
      {!rows && !error && <p className="muted">Loading…</p>}
      {rows && rows.length === 0 && <p className="muted">No prompts match.</p>}
      {rows && rows.length > 0 && (
        <ul className="admin__prompts">
          {[...rows].sort((a, b) => sortKey[sort](b) - sortKey[sort](a) || a.id - b.id).map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="admin__prompt"
                aria-current={selected === String(r.id) ? "true" : undefined}
                onClick={() => onSelect(r.id)}
              >
                <span className="admin__prompt-text">{r.text}</span>
                <span className="admin__prompt-meta">
                  <span className={`tag tag--${r.status}`}>{r.status}</span>
                  <span>{r.answer_count} answers</span>
                  {r.responses + r.passes + r.timeouts > 0 && (
                    <span title="Players who answered / passed or ran out of time">
                      {r.responses} played{r.passes + r.timeouts > 0 ? ` · ${r.passes + r.timeouts} skipped` : ""}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
