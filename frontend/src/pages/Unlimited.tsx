import { useEffect, useRef } from "react";
import { api } from "../api/endpoints";
import { Loading } from "../components/Loading";
import { PixelButton } from "../components/PixelButton";
import { useStartPlay } from "../game/useStartPlay";

/** The menu's Unlimited link: start a round straight away. */
export function Unlimited() {
  const { start, error } = useStartPlay();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start("unlimited", "Unlimited", api.startUnlimited, { remember: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (error) {
    return (
      <main className="page">
        <div className="panel panel--error" role="alert">
          <p className="panel__title">POINT OF ORDER</p>
          <p>{error}</p>
          <PixelButton variant="chip" to="/">
            HOME
          </PixelButton>
        </div>
      </main>
    );
  }
  return <Loading text="SHUFFLING THE ORDER PAPER…" />;
}
