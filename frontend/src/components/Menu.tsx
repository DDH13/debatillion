import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";

const LINKS = [
  { to: "/", label: "Today's round" },
  { to: "/unlimited", label: "Unlimited ∞" },
  { to: "/packs", label: "Packs" },
  { to: "/archive", label: "Archive ⟲" },
  { to: "/logbook", label: "Logbook" },
  { to: "/how-to-play", label: "How to play" },
];

export function Menu() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="menu-btn"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="side-menu"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "✕" : "☰"}
      </button>
      <div className={open ? "scrim is-open" : "scrim"} onClick={() => setOpen(false)} aria-hidden="true" />
      <nav id="side-menu" className={open ? "menu is-open" : "menu"} aria-hidden={!open}>
        <p className="menu__head">THE ORDER PAPER</p>
        <ul>
          {LINKS.map((l) => (
            <li key={l.to}>
              <NavLink to={l.to} end tabIndex={open ? 0 : -1}>
                ▸ {l.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
