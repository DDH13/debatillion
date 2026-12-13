import { useCallback, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { clearAdminKey, getAdminKey, setAdminKey } from "../../api/admin";
import "./admin.css";
import { Button } from "./Button";
import { LockContext } from "./context";
import { NewPrompt, PromptDetail } from "./PromptDetail";
import { PromptList } from "./PromptList";
import { Schedule } from "./Schedule";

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

  return (
    <div className="adm">
      {key ? (
        <LockContext.Provider value={lock}>
          <Console onSignOut={signOut} />
        </LockContext.Provider>
      ) : (
        <KeyGate
          rejected={rejected}
          onUnlock={(k) => {
            setAdminKey(k);
            setKey(k);
            setRejected(false);
          }}
        />
      )}
    </div>
  );
}

function KeyGate({
  rejected,
  onUnlock,
}: {
  rejected: boolean;
  onUnlock: (key: string) => void;
}) {
  const [value, setValue] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onUnlock(value.trim());
  };
  return (
    <main className="adm-gate">
      <form className="adm-card adm-gate__card" onSubmit={submit}>
        <h1 className="adm-gate__title">Debatillion admin</h1>
        <p className="adm-muted">
          Enter the admin key to manage prompts and answers.
        </p>
        {rejected && (
          <p className="adm-alert adm-alert--error" role="alert">
            That key was rejected. Try again.
          </p>
        )}
        <label className="adm-field">
          <span className="adm-field__label">Admin key</span>
          <input
            className="adm-input"
            type="password"
            autoComplete="current-password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
          />
        </label>
        <Button variant="primary" type="submit" disabled={!value.trim()}>
          Unlock
        </Button>
      </form>
    </main>
  );
}

function Console({ onSignOut }: { onSignOut: () => void }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("prompt");
  const view = params.get("view") === "schedule" ? "schedule" : "prompts";
  const [version, setVersion] = useState(0);

  const select = useCallback(
    (id: number | "new" | null) =>
      setParams(id === null ? {} : { prompt: String(id) }),
    [setParams],
  );
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const selectedId = selected && selected !== "new" ? Number(selected) : null;

  return (
    <>
      <header className="adm-topbar">
        <span className="adm-topbar__title">Debatillion admin</span>
        <nav className="adm-tabs" aria-label="Sections">
          <a
            href="/admin"
            className={`adm-tab${view === "prompts" ? " adm-tab--on" : ""}`}
            aria-current={view === "prompts" ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              setParams({});
            }}
          >
            Prompts
          </a>
          <a
            href="/admin?view=schedule"
            className={`adm-tab${view === "schedule" ? " adm-tab--on" : ""}`}
            aria-current={view === "schedule" ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              setParams({ view: "schedule" });
            }}
          >
            Schedule
          </a>
        </nav>
        <nav className="adm-topbar__actions">
          <a href="/" className="adm-link">
            Open the game
          </a>
          <Button small onClick={onSignOut}>
            Sign out
          </Button>
        </nav>
      </header>
      {view === "schedule" ? (
        <main className="adm-single">
          <Schedule />
        </main>
      ) : (
        <main className="adm-layout">
          <PromptList selected={selected} version={version} onSelect={select} />
          <section className="adm-main" aria-label="Prompt editor">
            {selected === "new" ? (
              <NewPrompt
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
                onChanged={bump}
                onDeleted={() => {
                  bump();
                  select(null);
                }}
              />
            ) : (
              <div className="adm-card adm-empty adm-muted">
                Pick a prompt from the list, or create a new one.
              </div>
            )}
          </section>
        </main>
      )}
    </>
  );
}
