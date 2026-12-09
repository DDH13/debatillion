import type { TopAnswer } from "../api/types";

function norm(s: string | null) {
  return (s ?? "").trim().toLowerCase();
}

export function TopAnswers({ answers, yours, color }: { answers: TopAnswer[]; yours: string | null; color?: string }) {
  if (!answers.length) return <p className="muted">No votes counted yet.</p>;
  const max = Math.max(...answers.map((a) => a.share), 0.0001);
  return (
    <ol className="top">
      {answers.slice(0, 5).map((a) => {
        const mine = norm(a.answer) === norm(yours);
        return (
          <li key={a.answer} className={mine ? "top__row is-mine" : "top__row"}>
            <span className="top__name">
              {a.answer}
              {mine && " ◀ you"}
            </span>
            <span className="top__bar">
              <span style={{ width: `${(a.share / max) * 100}%`, ...(mine && color ? { background: color } : {}) }} />
            </span>
            <span className="top__pct">{Math.round(a.share * 100)}%</span>
          </li>
        );
      })}
    </ol>
  );
}
