import { useState, type FormEvent, type ReactNode } from "react";
import type { AdminPromptIn, PackOut, PromptStatus } from "../../api/types";
import { PixelButton } from "../../components/PixelButton";

export interface PromptFields {
  text: string;
  rules_note: string | null;
  pack_slug: string | null;
  status: PromptStatus;
  min_sample: number;
}

export const EMPTY_PROMPT: PromptFields = {
  text: "",
  rules_note: null,
  pack_slug: null,
  status: "draft",
  min_sample: 30,
};

interface Props {
  initial: PromptFields;
  packs: PackOut[];
  busy: boolean;
  submitLabel: string;
  /** Receives only the fields that differ from `initial`. */
  onSubmit: (changes: Partial<AdminPromptIn>) => void;
  children?: ReactNode;
}

export function PromptForm({ initial, packs, busy, submitLabel, onSubmit, children }: Props) {
  const [text, setText] = useState(initial.text);
  const [rules, setRules] = useState(initial.rules_note ?? "");
  const [pack, setPack] = useState(initial.pack_slug ?? "");
  const [status, setStatus] = useState<PromptStatus>(initial.status);
  const [minSample, setMinSample] = useState(String(initial.min_sample));

  const changes: Partial<AdminPromptIn> = {};
  if (text.trim() !== initial.text) changes.text = text.trim();
  if ((rules.trim() || null) !== initial.rules_note) changes.rules_note = rules.trim() || null;
  if ((pack || null) !== initial.pack_slug) changes.pack_slug = pack || null;
  if (status !== initial.status) changes.status = status;
  const sample = Number(minSample);
  const sampleValid = Number.isInteger(sample) && sample >= 1;
  if (sampleValid && sample !== initial.min_sample) changes.min_sample = sample;

  const valid = text.trim().length > 0 && sampleValid;
  const dirty = Object.keys(changes).length > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && dirty && !busy) onSubmit(changes);
  };

  // Keep a pack that isn't in the list (e.g. the list failed to load) selectable.
  const packOptions = initial.pack_slug && !packs.some((p) => p.slug === initial.pack_slug)
    ? [...packs, { slug: initial.pack_slug, title: initial.pack_slug, description: null, prompt_count: 0 }]
    : packs;

  return (
    <form className="admin__form" onSubmit={submit}>
      <label className="field">
        <span className="field__label">Prompt</span>
        <textarea rows={2} value={text} maxLength={300} onChange={(e) => setText(e.target.value)} required />
      </label>
      <label className="field">
        <span className="field__label">Rules note</span>
        <input
          value={rules}
          maxLength={500}
          placeholder="e.g. Latin or English names accepted"
          onChange={(e) => setRules(e.target.value)}
        />
      </label>
      <div className="admin__form-row">
        <label className="field">
          <span className="field__label">Pack</span>
          <select value={pack} onChange={(e) => setPack(e.target.value)}>
            <option value="">— none —</option>
            {packOptions.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as PromptStatus)}>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="retired">Retired</option>
          </select>
        </label>
        <label className="field">
          <span className="field__label" title="Answers needed before scores stop being provisional">
            Min sample
          </span>
          <input type="number" min={1} value={minSample} onChange={(e) => setMinSample(e.target.value)} />
        </label>
      </div>
      <div className="admin__actions">
        <PixelButton variant="chip" type="submit" disabled={!valid || !dirty || busy}>
          {busy ? "…" : submitLabel}
        </PixelButton>
        {children}
      </div>
    </form>
  );
}
