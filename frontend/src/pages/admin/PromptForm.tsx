import { useState, type FormEvent, type ReactNode } from "react";
import type { AdminPromptIn, PromptStatus } from "../../api/types";
import { Button } from "./Button";

export interface PromptFields {
  text: string;
  rules_note: string | null;
  status: PromptStatus;
  min_sample: number;
}

export const EMPTY_PROMPT: PromptFields = {
  text: "",
  rules_note: null,
  status: "draft",
  min_sample: 30,
};

interface Props {
  initial: PromptFields;
  busy: boolean;
  submitLabel: string;
  /** Receives only the fields that differ from `initial`. */
  onSubmit: (changes: Partial<AdminPromptIn>) => void;
  children?: ReactNode;
}

export function PromptForm({ initial, busy, submitLabel, onSubmit, children }: Props) {
  const [text, setText] = useState(initial.text);
  const [rules, setRules] = useState(initial.rules_note ?? "");
  const [status, setStatus] = useState<PromptStatus>(initial.status);
  const [minSample, setMinSample] = useState(String(initial.min_sample));

  const changes: Partial<AdminPromptIn> = {};
  if (text.trim() !== initial.text) changes.text = text.trim();
  if ((rules.trim() || null) !== initial.rules_note) changes.rules_note = rules.trim() || null;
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

  return (
    <form className="adm-form" onSubmit={submit}>
      <label className="adm-field">
        <span className="adm-field__label">Prompt</span>
        <textarea
          className="adm-input"
          rows={2}
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          required
        />
      </label>
      <label className="adm-field">
        <span className="adm-field__label">Rules note</span>
        <input
          className="adm-input"
          value={rules}
          maxLength={500}
          placeholder="e.g. Latin or English names accepted"
          onChange={(e) => setRules(e.target.value)}
        />
      </label>
      <div className="adm-form__row">
        <label className="adm-field">
          <span className="adm-field__label">Status</span>
          <select className="adm-input" value={status} onChange={(e) => setStatus(e.target.value as PromptStatus)}>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="retired">Retired</option>
          </select>
        </label>
        <label className="adm-field">
          <span className="adm-field__label" title="Answers needed before rarity scores can reach Silver Bullet">
            Min sample
          </span>
          <input
            className="adm-input"
            type="number"
            min={1}
            value={minSample}
            onChange={(e) => setMinSample(e.target.value)}
          />
        </label>
      </div>
      <div className="adm-actions">
        <Button variant="primary" type="submit" disabled={!valid || !dirty || busy}>
          {busy ? "Saving…" : submitLabel}
        </Button>
        {children}
      </div>
    </form>
  );
}
