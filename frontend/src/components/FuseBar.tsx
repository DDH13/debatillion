const SEGMENTS = 25;

export function FuseBar({ fraction, secondsLeft, urgent }: { fraction: number; secondsLeft: number; urgent: boolean }) {
  const lit = Math.ceil(fraction * SEGMENTS);
  return (
    <div className={urgent ? "fuse fuse--urgent" : "fuse"}>
      <div
        className="fuse__track"
        role="progressbar"
        aria-label="Time left"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fraction * 100)}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const on = i < lit;
          // Drains cyan → magenta as the fuse burns down.
          const hot = i / SEGMENTS > fraction - 0.2 || urgent;
          return <span key={i} className={`fuse__seg${on ? (hot ? " is-hot" : " is-on") : ""}`} />;
        })}
        {lit > 0 && <span className="fuse__spark" style={{ left: `calc(${(lit / SEGMENTS) * 100}% - 6px)` }} />}
      </div>
      <span className="fuse__secs" aria-live="off">
        {Math.ceil(secondsLeft)}s
      </span>
    </div>
  );
}
