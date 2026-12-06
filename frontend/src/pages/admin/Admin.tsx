import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { adminApi, clearAdminKey, getAdminKey, setAdminKey } from "../../api/admin";
import type { PackOut } from "../../api/types";
import { PixelButton } from "../../components/PixelButton";
import { LockContext } from "./context";
import { NewPrompt, PromptDetail } from "./PromptDetail";
import { PromptList } from "./PromptList";

export function Admin() {
  const [key, setKey] = useState(getAdminKey);
  const [rejected, setRejected] = useState(false);

  const lock = useCallback(() => {
    clearAdminKey();
    setKey(null);
    setRejected(true);
  }, []);
  const signOut = useCallback(() => {
    clearAdminKey();
    setKey(null);
    setRejected(false);
  }, []);

  if (!key) {
    return (
      <KeyGate
        rejected={rejected}
        onUnlock={(k) => {
          setAdminKey(k);
          setKey(k);
          setRejected(false);
        }}
      />
    );
  }
  return (
    <LockContext.Provider value={lock}>
      <Console onSignOut={signOut} />
    </LockContext.Provider>
  );
}

function KeyGate({ rejected, onUnlock }: { rejected: boolean; onUnlock: (key: string) => void }) {
  const [value, setValue] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onUnlock(value.trim());
  };
  return (
    <main className="page">
      <header className="page__head">
        <h2>THE CLERK'S DESK</h2>
        <p className="muted">Staff only. Enter the admin key to manage prompts and answers.</p>
      </header>
      <form className="panel admin-gate" onSubmit={submit}>
        {rejected && (
          <p className="notice" role="alert">
            That key was rejected. Try again.
          </p>
        )}
        <label className="field">
          <span className="field__label">Admin key</span>
          <input
            type="password"
            autoComplete="current-password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
          />
        </label>
        <PixelButton variant="chip" type="submit" disabled={!value.trim()}>
          UNLOCK
        </PixelButton>
      </form>
    </main>
  );
}

function Console({ onSignOut }: { onSignOut: () => void }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("prompt");
  const [version, setVersion] = useState(0);
  const [packs, setPacks] = useState<PackOut[]>([]);

  useEffect(() => {
    let live = true;
    adminApi.packs().then(
      (p) => live && setPacks(p),
      () => live && setPacks([]),
    );
    return () => {
      live = false;
    };
  }, []);

  const select = useCallback(
    (id: number | "new" | null) => setParams(id === null ? {} : { prompt: String(id) }),
    [setParams],
  );
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const selectedId = selected && selected !== "new" ? Number(selected) : null;

  return (
    <main className="page page--wide admin">
      <header className="page__head admin__head">
        <h2>THE CLERK'S DESK</h2>
        <PixelButton variant="ghost" onClick={onSignOut}>
          LOCK
        </PixelButton>
      </header>
      <div className="admin__grid">
        <PromptList selected={selected} version={version} packs={packs} onSelect={select} />
        <section className="admin__main" aria-label="Prompt editor">
          {selected === "new" ? (
            <NewPrompt
              packs={packs}
              onCreated={(id) => {
                bump();
                select(id);
              }}
              onCancel={() => select(null)}
            />
          ) : selectedId !== null && Number.isInteger(selectedId) ? (
            <PromptDetail
              key={selectedId}
              id={selectedId}
              packs={packs}
              onChanged={bump}
              onDeleted={() => {
                bump();
                select(null);
              }}
            />
          ) : (
            <div className="panel admin__empty muted">Pick a prompt from the list, or start a new one.</div>
          )}
        </section>
      </div>
    </main>
  );
}
