import { Link, Route, Routes, useLocation } from "react-router-dom";
import { CrtOverlay } from "./components/CrtOverlay";
import { Menu } from "./components/Menu";
import { PixelButton } from "./components/PixelButton";
import { Title } from "./components/Title";
import { Admin } from "./pages/admin/Admin";
import { Archive } from "./pages/Archive";
import { Home } from "./pages/Home";
import { HowTo } from "./pages/HowTo";
import { Logbook } from "./pages/Logbook";
import { Packs } from "./pages/Packs";
import { Play } from "./pages/Play";
import { Results } from "./pages/Results";
import { Unlimited } from "./pages/Unlimited";

function NotFound() {
  return (
    <main className="page">
      <div className="panel" style={{ textAlign: "center" }}>
        <p className="panel__title">OUT OF ORDER</p>
        <p>There's no such motion before the house.</p>
        <PixelButton variant="chip" to="/">
          HOME
        </PixelButton>
      </div>
    </main>
  );
}

export function App() {
  const { pathname } = useLocation();
  return (
    <>
      {pathname !== "/" && (
        <Link to="/" className="brand-link" aria-label="Debatillion home">
          <Title small as="div" />
        </Link>
      )}
      <Menu />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/play/:playId" element={<Play />} />
        <Route path="/results/:playId" element={<Results />} />
        <Route path="/archive" element={<Archive />} />
        <Route path="/packs" element={<Packs />} />
        <Route path="/unlimited" element={<Unlimited />} />
        <Route path="/logbook" element={<Logbook />} />
        <Route path="/how-to-play" element={<HowTo />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <CrtOverlay />
    </>
  );
}
