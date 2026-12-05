export function Loading({ text = "CALLING THE HOUSE TO ORDER…" }: { text?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <svg className="loading__gavel" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="3" y="3" width="8" height="4" fill="#ffd166" />
        <rect x="2" y="4" width="1" height="2" fill="#c99b3d" />
        <rect x="11" y="4" width="1" height="2" fill="#c99b3d" />
        <rect x="6" y="7" width="2" height="7" fill="#a8743a" />
        <rect x="9" y="13" width="6" height="2" fill="#4de3ff" />
      </svg>
      <p className="loading__text">{text}</p>
    </div>
  );
}
