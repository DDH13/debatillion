import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi } from "../../api/admin";
import type {
  AdminPromptSummary,
  Schedule as ScheduleData,
  ScheduledDay,
} from "../../api/types";
import { Button } from "./Button";
import { useFail } from "./context";

const ROUND_SIZE = 7;
/** The nightly job fills this many days ahead with prompts no daily has used yet. */
const AUTO_DAYS = 7;

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

/** Pick which prompts each day's round holds, and in what order. */
export function Schedule() {
  const fail = useFail();
  const [data, setData] = useState<ScheduleData | null>(null);
  const [weeks, setWeeks] = useState(4);
  const [showPast, setShowPast] = useState(false);
  const [prompts, setPrompts] = useState<AdminPromptSummary[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The server's game day; the first load (default range: a week back, four ahead) tells us.
  const today = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const fresh = today.current
        ? await adminApi.schedule({
            from: addDays(today.current, -7),
            to: addDays(today.current, weeks * 7),
          })
        : await adminApi.schedule();
      today.current = fresh.today;
      setData(fresh);
      setError(null);
    } catch (err) {
      setError(fail(err));
    }
  }, [fail, weeks]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    adminApi
      .prompts({ status: "approved" })
      .then(setPrompts)
      .catch((err) => setError(fail(err)));
  }, [fail]);

  if (!data) {
    return (
      <div className="adm-card adm-empty adm-muted">
        {error ? (
          <span role="alert" className="adm-alert adm-alert--error">
            {error}
          </span>
        ) : (
          "Loading the schedule…"
        )}
      </div>
    );
  }

  const days = data.days.filter((d) => showPast || d.date >= data.today);
  // The automatic pick takes 7 prompts no day has used, earliest empty day first.
  const unused = prompts.filter((p) => !data.prompt_days[p.id]?.length).length;
  const autoFilled = new Set(
    data.days
      .filter((d) => d.date >= data.today && d.round_id === null)
      .slice(0, Math.floor(unused / ROUND_SIZE))
      .map((d) => d.date),
  );
  return (
    <div className="adm-schedule">
      <div className="adm-card">
        <h2 className="adm-h2">Daily schedule</h2>
        <p className="adm-muted adm-hint">
          Each day&apos;s round is 1 to {ROUND_SIZE} approved prompts, played in
          the order shown. Every night the next {AUTO_DAYS} days are filled with
          prompts no day has used yet; pick prompts yourself to change any of
          them. A day can&apos;t change once it&apos;s past or a player has
          started it.
        </p>
        <label className="adm-check">
          <input
            type="checkbox"
            checked={showPast}
            onChange={(e) => setShowPast(e.target.checked)}
          />
          Show the past week
        </label>
        {error && (
          <p className="adm-alert adm-alert--error" role="alert">
            {error}
          </p>
        )}
      </div>

      {days.map((day) =>
        editing === day.date ? (
          <DayEditor
            key={day.date}
            day={day}
            autoFill={autoFilled.has(day.date)}
            today={data.today}
            prompts={prompts}
            promptDays={data.prompt_days}
            onDone={async () => {
              setEditing(null);
              await load();
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <DayCard
            key={day.date}
            day={day}
            autoFill={autoFilled.has(day.date)}
            today={data.today}
            onEdit={editing === null ? () => setEditing(day.date) : undefined}
          />
        ),
      )}

      <Button onClick={() => setWeeks((w) => w + 4)}>Show 4 more weeks</Button>
    </div>
  );
}

function DayHeader({
  day,
  today,
  autoFill,
}: {
  day: ScheduledDay;
  today: string;
  autoFill: boolean;
}) {
  let state: string;
  let warn = false;
  if (day.plays > 0)
    state = `Started by ${day.plays} player${day.plays === 1 ? "" : "s"}`;
  else if (day.round_id !== null)
    state = day.date < today ? "Not played" : "Not started";
  else if (day.date < today) state = "No round";
  else if (autoFill) {
    state =
      day.date < addDays(today, AUTO_DAYS)
        ? "Empty: filled automatically with unused prompts tonight"
        : "Empty: filled automatically with unused prompts nearer the day";
  } else {
    state =
      "Empty, and no unused prompts are left to fill it: players will get no round";
    warn = true;
  }
  return (
    <div className="adm-day__head">
      <h3 className="adm-day__date">
        {dayLabel(day.date)}
        {day.date === today && (
          <span className="adm-badge adm-badge--approved">Today</span>
        )}
      </h3>
      {day.number !== null && (
        <span className="adm-muted">Round #{day.number}</span>
      )}
      <span className={`adm-day__state ${warn ? "adm-warn" : "adm-muted"}`}>
        {state}
      </span>
    </div>
  );
}

function DayCard({
  day,
  today,
  autoFill,
  onEdit,
}: {
  day: ScheduledDay;
  today: string;
  autoFill: boolean;
  onEdit?: () => void;
}) {
  return (
    <section
      className={`adm-card adm-day${day.editable ? "" : " adm-day--fixed"}`}
      aria-label={dayLabel(day.date)}
    >
      <DayHeader day={day} today={today} autoFill={autoFill} />
      {day.prompts.length > 0 ? (
        <ol className="adm-day__prompts">
          {day.prompts.map((p) => (
            <li key={p.position}>
              {p.text}
              {p.status !== "approved" && (
                <span className={`adm-badge adm-badge--${p.status}`}>
                  {p.status}
                </span>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="adm-muted adm-day__none">No prompts.</p>
      )}
      {day.editable && (
        <div className="adm-actions">
          <Button small onClick={onEdit} disabled={!onEdit}>
            {day.round_id === null ? "Pick prompts" : "Edit"}
          </Button>
        </div>
      )}
    </section>
  );
}

function DayEditor({
  day,
  today,
  autoFill,
  prompts,
  promptDays,
  onDone,
  onCancel,
}: {
  day: ScheduledDay;
  today: string;
  autoFill: boolean;
  prompts: AdminPromptSummary[];
  promptDays: Record<string, string[]>;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const fail = useFail();
  const [picks, setPicks] = useState<{ id: number; text: string }[]>(() =>
    day.prompts.map((p) => ({ id: p.prompt_id, text: p.text })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const otherDays = (id: number) =>
    (promptDays[id] ?? []).filter((d) => d !== day.date);
  const usedNote = (id: number) => {
    const others = otherDays(id);
    return others.length ? `also on ${others.map(shortDay).join(", ")}` : "";
  };
  const unchanged =
    picks.length === day.prompts.length &&
    picks.every((p, i) => p.id === day.prompts[i].prompt_id);
  const available = prompts
    .filter((p) => !picks.some((x) => x.id === p.id))
    .sort(
      (a, b) =>
        Number(otherDays(a.id).length > 0) -
          Number(otherDays(b.id).length > 0) || a.id - b.id,
    );

  const move = (i: number, by: number) =>
    setPicks((list) => {
      const next = [...list];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onDone();
    } catch (err) {
      setError(fail(err));
      setBusy(false);
    }
  };

  return (
    <section
      className="adm-card adm-day adm-day--editing"
      aria-label={`Edit ${dayLabel(day.date)}`}
    >
      <DayHeader day={day} today={today} autoFill={autoFill} />
      {picks.length > 0 ? (
        <ol className="adm-day__picks">
          {picks.map((p, i) => (
            <li key={p.id}>
              <span className="adm-day__pick-text">
                {p.text}
                {usedNote(p.id) && (
                  <span className="adm-muted"> · {usedNote(p.id)}</span>
                )}
              </span>
              <span className="adm-day__pick-actions">
                <Button
                  small
                  variant="ghost"
                  aria-label={`Move up: ${p.text}`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </Button>
                <Button
                  small
                  variant="ghost"
                  aria-label={`Move down: ${p.text}`}
                  disabled={i === picks.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </Button>
                <Button
                  small
                  variant="ghost"
                  aria-label={`Remove: ${p.text}`}
                  onClick={() =>
                    setPicks((list) => list.filter((x) => x.id !== p.id))
                  }
                >
                  Remove
                </Button>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="adm-muted adm-day__none">No prompts picked yet.</p>
      )}
      <div className="adm-day__add">
        <select
          className="adm-input"
          aria-label="Add a prompt"
          value=""
          disabled={picks.length >= ROUND_SIZE || available.length === 0}
          onChange={(e) => {
            const p = prompts.find((x) => x.id === Number(e.target.value));
            if (p) setPicks((list) => [...list, { id: p.id, text: p.text }]);
          }}
        >
          <option value="">
            {picks.length >= ROUND_SIZE
              ? `A round holds at most ${ROUND_SIZE} prompts`
              : available.length === 0
                ? "No more approved prompts"
                : "Add a prompt…"}
          </option>
          {available.map((p) => (
            <option key={p.id} value={p.id}>
              {p.text}
              {usedNote(p.id) ? ` (${usedNote(p.id)})` : ""}
            </option>
          ))}
        </select>
        <span className="adm-muted">
          {picks.length} of {ROUND_SIZE}
        </span>
      </div>
      {error && (
        <p className="adm-alert adm-alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="adm-actions">
        <Button
          variant="primary"
          disabled={busy || picks.length === 0 || unchanged}
          onClick={() =>
            void run(() =>
              adminApi.setDay(
                day.date,
                picks.map((p) => p.id),
              ),
            )
          }
        >
          Save
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        {day.round_id !== null && (
          <Button
            variant="danger"
            className="adm-day__clear"
            disabled={busy}
            title="Remove this day's round; the nightly job fills it again with unused prompts, if any are left"
            onClick={() => void run(() => adminApi.clearDay(day.date))}
          >
            Clear day
          </Button>
        )}
      </div>
    </section>
  );
}
