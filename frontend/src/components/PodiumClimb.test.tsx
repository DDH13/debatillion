import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import { PodiumClimb } from "./PodiumClimb";
import { REVEAL_HOLD_MS, REVEAL_RISE_MS } from "../game/reveal";

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((q: string) => ({ matches: reduce && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} })),
  );
}

const lit = (c: HTMLElement) => [...c.querySelectorAll(".climb__step.is-lit")].map((e) => Number(e.getAttribute("data-step")));
const climber = (c: HTMLElement) => c.querySelector(".climber")!.getAttribute("class")!;

describe("PodiumClimb", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    stubReducedMotion(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("draws five labelled steps, the trophy and the man holding his answer", () => {
    const { container } = render(<PodiumClimb answer="Lincoln-Douglas" tier="rare_rebuttal" onDone={() => {}} />);
    for (const label of ["STOCK ARGUMENT · 10", "FINE POINT · 30", "RARE REBUTTAL · 60", "ESOTERIC THEORY · 85", "SILVER BULLET · 100"]) {
      expect(screen.getByText((_, el) => !!el?.classList.contains("climb__label") && el.textContent === label)).toBeInTheDocument();
    }
    expect(container.querySelector(".trophy")).not.toBeNull();
    expect(container.querySelector(".climber")).not.toBeNull();
    expect(screen.getByText("“Lincoln-Douglas”")).toBeInTheDocument();
    expect(container.querySelector(".climb")).toHaveAttribute("aria-hidden", "true");
    expect(lit(container)).toEqual([]);
  });

  it("lights the steps in order up to the tier and no further", () => {
    const onProgress = vi.fn();
    const { container } = render(<PodiumClimb answer="x" tier="rare_rebuttal" onDone={() => {}} onProgress={onProgress} />);
    const seen: number[][] = [];
    for (let ms = 0; ms <= REVEAL_RISE_MS + REVEAL_HOLD_MS; ms += 100) {
      act(() => vi.advanceTimersByTime(100));
      seen.push(lit(container));
    }
    expect(seen.at(-1)).toEqual([1, 2, 3]);
    for (let i = 1; i < seen.length; i++) expect(seen[i].length).toBeGreaterThanOrEqual(seen[i - 1].length);
    expect(seen.some((s) => s.length === 1)).toBe(true);
    expect(onProgress.mock.calls.map((c) => c[0])).toEqual([0, 1, 2, 3]);
  });

  it("walks with alternating frames and arrives at the trophy for Silver Bullet", () => {
    const { container } = render(<PodiumClimb answer="x" tier="silver_bullet" onDone={() => {}} />);
    const frames = new Set<string>();
    for (let ms = 0; ms < 1200; ms += 33) {
      act(() => vi.advanceTimersByTime(33));
      frames.add(climber(container));
    }
    expect([...frames].some((f) => f.includes("climber--walk-a"))).toBe(true);
    expect([...frames].some((f) => f.includes("climber--walk-b"))).toBe(true);
    expect([...frames].some((f) => f.includes("climber--hop"))).toBe(true);
    act(() => vi.advanceTimersByTime(REVEAL_RISE_MS));
    expect(climber(container)).toContain("climber--arrive");
    expect(lit(container)).toEqual([1, 2, 3, 4, 5]);
    expect(container.querySelector(".climb")).toHaveClass("is-best");
  });

  it("finishes once after the climb and the hold, and can't be skipped", () => {
    const onDone = vi.fn();
    const { container } = render(<PodiumClimb answer="x" tier="stock_argument" onDone={onDone} />);
    act(() => vi.advanceTimersByTime(800));
    fireEvent.click(container.querySelector(".climb")!);
    fireEvent.keyDown(document.body, { key: "Enter" });
    fireEvent.keyDown(document.body, { key: " " });
    act(() => vi.advanceTimersByTime(REVEAL_RISE_MS + REVEAL_HOLD_MS - 800 - 150));
    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(300));
    expect(onDone).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(2000));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("with reduced motion it finishes straight away", () => {
    stubReducedMotion(true);
    const onDone = vi.fn();
    render(<PodiumClimb answer="x" tier="esoteric_theory" onDone={onDone} />);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
