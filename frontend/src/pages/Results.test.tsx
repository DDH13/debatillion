import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { PlayResults, PromptResult } from "../api/types";

vi.mock("../api/endpoints", () => ({ api: { results: vi.fn() } }));

import { api } from "../api/endpoints";
import { Results } from "./Results";

const mocked = api as unknown as { results: ReturnType<typeof vi.fn> };

function prompt(position: number, over: Partial<PromptResult> = {}): PromptResult {
  return {
    position,
    text: `Prompt number ${position}`,
    rules_note: null,
    outcome: "answered",
    your_answer: `Answer ${position}`,
    tier: "stock_argument",
    tier_label: "Stock Argument",
    points: 10,
    provisional: false,
    your_count: 5,
    your_share: 0.5,
    total_answers: 10,
    top_answers: [
      { answer: "Divergent", count: 5, share: 0.5 },
      { answer: `Answer ${position}`, count: 5, share: 0.5 },
    ],
    gem: null,
    ...over,
  };
}

function results(over: Partial<PlayResults> = {}): PlayResults {
  return {
    play_id: "p1",
    round: { id: 1, kind: "daily", number: 1, round_date: "2026-12-09", prompt_count: 3, played: true, finished: true },
    total_points: 95,
    rescored: false,
    prompts: [
      prompt(1, { tier: "esoteric_theory", tier_label: "Esoteric Theory", points: 85, provisional: true, your_answer: "We", your_count: 1, gem: "We" }),
      prompt(2, { outcome: "passed", your_answer: null, tier: null, tier_label: null, points: 0, your_count: 0 }),
      prompt(3),
    ],
    share_text: "Debatillion #1 🟪⬛⬜ 95 pts 🔥1",
    streak: 1,
    house: { players: 4, better_than: 0.6667, buckets: [1, 0, 2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0] },
    ...over,
  };
}

function renderResults() {
  return render(
    <MemoryRouter initialEntries={["/results/p1"]}>
      <Routes>
        <Route path="/results/:playId" element={<Results />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Results page", () => {
  beforeEach(() => mocked.results.mockReset());

  it("places you in the house", async () => {
    mocked.results.mockResolvedValue(results());
    renderResults();
    const caption = await screen.findByText(/of today's house/);
    expect(caption).toHaveTextContent("Better than 67% of today's house · 4 players");
    expect(document.querySelectorAll(".house__col")).toHaveLength(14);
    expect(document.querySelectorAll(".house__col.is-you")).toHaveLength(1);
  });

  it("says so when you're the first to finish", async () => {
    mocked.results.mockResolvedValue(results({ house: { players: 1, better_than: 0, buckets: new Array(14).fill(0) } }));
    renderResults();
    expect(await screen.findByText(/First to divide the house/)).toBeInTheDocument();
    expect(document.querySelector(".house")).toBeNull();
  });

  it("logs the climb: one column per prompt, as high as its tier, misses as stubs", async () => {
    mocked.results.mockResolvedValue(results());
    renderResults();
    const log = await screen.findByRole("img", { name: /Prompt 1: Esoteric Theory/ });
    const cols = log.querySelectorAll(".climblog__col");
    expect(cols).toHaveLength(3);
    expect(cols[0].querySelectorAll(".climblog__step")).toHaveLength(4);
    expect(cols[1]).toHaveClass("is-miss");
    expect(cols[1]).toHaveTextContent("PASS");
    expect(cols[2].querySelectorAll(".climblog__step")).toHaveLength(1);
  });

  it("marks your best tier on the order paper", async () => {
    mocked.results.mockResolvedValue(results());
    renderResults();
    await screen.findByText("THE ORDER PAPER");
    const lit = [...document.querySelectorAll(".legend__row.is-lit")].map((r) => r.getAttribute("data-tier"));
    expect(lit).toEqual(["esoteric_theory", "stock_argument"]);
    const best = document.querySelector('.legend__row[data-tier="esoteric_theory"]')!;
    expect(best).toHaveTextContent("◀ your best");
  });

  it("opens a prompt for the house's answers, with the rarity strip and the provisional note", async () => {
    mocked.results.mockResolvedValue(results());
    renderResults();
    const row = await screen.findByRole("button", { name: /Prompt number 1/ });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(row).toHaveTextContent("Nobody else gave this");
    expect(screen.queryByText(/provisional: Silver Bullet unlocks/)).toBeNull();
    await userEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    const detail = document.getElementById("board-1")!;
    expect(within(detail).getByText("ESOTERIC THEORY · 4 of 5")).toBeInTheDocument();
    expect(within(detail).getByText(/provisional: Silver Bullet unlocks once more players have answered/)).toBeInTheDocument();
    expect(within(detail).getByText("★ Gem of the day: We")).toBeInTheDocument();
    expect(detail.querySelectorAll(".rarity__step.is-lit")).toHaveLength(4);
    await userEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "false");
  });

  it("tells you what the house said on a prompt you missed", async () => {
    mocked.results.mockResolvedValue(results());
    renderResults();
    const row = await screen.findByRole("button", { name: /Prompt number 2/ });
    expect(row).toHaveTextContent("— passed");
    expect(row).toHaveTextContent("The house said: Divergent");
  });

  it("shows the share text once and stamps a toast when copied", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    mocked.results.mockResolvedValue(results());
    renderResults();
    await screen.findByText("Debatillion #1 🟪⬛⬜ 95 pts 🔥1");
    expect(screen.getAllByText(/Debatillion #1/)).toHaveLength(1);
    await act(async () => {
      screen.getByRole("button", { name: "COPY / SHARE" }).click();
    });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Debatillion #1 🟪⬛⬜ 95 pts 🔥1"));
    expect(screen.getByRole("status")).toHaveTextContent("COPIED · NO ANSWERS INCLUDED");
    expect(screen.getByRole("status")).toHaveClass("toast");
  });
});
