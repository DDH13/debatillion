import { useEffect, useRef, useState } from "react";

export const URGENT_SECONDS = 5;
const TICK_MS = 100;

export interface Countdown {
  secondsLeft: number;
  /** 1 = full fuse, 0 = burnt out. */
  fraction: number;
  urgent: boolean;
  expired: boolean;
}

/**
 * Display-only countdown to a local deadline (ms, Date.now() scale). The server decides
 * whether an answer was in time; this only drains the fuse and triggers the auto-pass.
 */
export function useCountdown(deadlineMs: number | null, totalSeconds: number, onExpire: () => void): Countdown {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    fired.current = false;
    if (deadlineMs === null) return;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (t >= deadlineMs && !fired.current) {
        fired.current = true;
        onExpireRef.current();
      }
    };
    tick();
    const id = setInterval(tick, TICK_MS);
    return () => clearInterval(id);
  }, [deadlineMs]);

  if (deadlineMs === null) return { secondsLeft: totalSeconds, fraction: 1, urgent: false, expired: false };
  const secondsLeft = Math.max(0, (deadlineMs - now) / 1000);
  return {
    secondsLeft,
    fraction: Math.min(1, secondsLeft / Math.max(1, totalSeconds)),
    urgent: secondsLeft <= URGENT_SECONDS,
    expired: secondsLeft <= 0,
  };
}
