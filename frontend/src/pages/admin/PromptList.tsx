import { useEffect, useState } from "react";
import { adminApi } from "../../api/admin";
import type { AdminPromptSummary, PackOut, PromptStatus } from "../../api/types";
import { PixelButton } from "../../components/PixelButton";
import { useFail } from "./context";

interface Props {
  selected: string | null;
  version: number;
  packs: PackOut[];
  onSelect: (id: number | "new") => void;
}

export function PromptList({ selected, version, packs, onSelect }: Props) {
  const fail = useFail();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<PromptStatus | "">("");
  const [pack, setPack] = useState("");
  const [rows, setRows] = useState<AdminPromptSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let live = true;
    setError(null);
    adminApi.prompts({ q: query, status, pack }).then(
      (r) => live && setRows(r),
      (e) => live && setError(fail(e)),
    );
    return () => {
      live = false;
    };
  }, [query, status, pack, version, fail]);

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
        <select className="admin__input" aria-label="Pack filter" value={pack} onChange={(e) => setPack(e.target.value)}>
          <option value="">Any pack</option>
          {packs.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.title}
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
          {rows.map((r) => (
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
                  {r.pack_slug && <span>{r.pack_slug}</span>}
                  <span>{r.answer_count} answers</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
