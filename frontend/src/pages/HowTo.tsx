import { HowToPlayList } from "../components/HowToPlay";
import { PixelButton } from "../components/PixelButton";

export function HowTo() {
  return (
    <main className="page">
      <header className="page__head">
        <h2>HOW TO PLAY</h2>
      </header>
      <section className="howto">
        <HowToPlayList />
      </section>
      <div className="row">
        <PixelButton to="/">▶ TAKE THE FLOOR</PixelButton>
      </div>
    </main>
  );
}
