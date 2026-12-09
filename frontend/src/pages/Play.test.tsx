import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { AnswerOut, ServedPrompt } from "../api/types";
import { saveMeta, markServing, markResolved, loadProgress } from "../game/progress";

vi.mock("../api/endpoints", () => ({
  api: {
    serve: vi.fn(),
    answer: vi.fn(),
    pass: vi.fn(),
    finish: vi.fn(),
  },
}));

import { api } from "../api/endpoints";
import { Play } from "./Play";

const mocked = api as unknown as {
  serve: ReturnType<typeof vi.fn>;
  answer: ReturnType<typeof vi.fn>;
  pass: ReturnType<typeof vi.fn>;
  finish: ReturnType<typeof vi.fn>;
};

function served(position: number, over: Partial<ServedPrompt> = {}): ServedPrompt {
  const now = Date.now();
  return {
    position,
    prompt_count: 7,
    text: `Prompt number ${position}`,
    rules_note: position === 1 ? "formats still in use" : null,
    served_at: new Date(now).toISOString(),
    deadline: new Date(now + 25_000).toISOString(),
    seconds_remaining: 25,
    outcome: "pending",
    ...over,
  };
}

function ResultsStub() {
  const loc = useLocation();
  const total = (loc.state as { results?: { total_points: number } } | null)?.results?.total_points;
  return <p>RESULTS PAGE {total}</p>;
}

function renderPlay(playId = "play-1") {
  return render(
    <MemoryRouter initialEntries={[`/play/${playId}`]}>
      <Routes>
        <Route path="/play/:playId" element={<Play />} />
        <Route path="/results/:playId" element={<ResultsStub />} />
      </Routes>
    </MemoryRouter>,
  );
}

const accepted = (points: number, tier: string, answer: string): AnswerOut => ({
  status: "accepted",
  seconds_remaining: 10,
  answer,
  tier,
  tier_label: tier,
  points,
  provisional: false,
});

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((q: string) => ({ matches: reduce && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} })),
  );
}

describe("Play page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    // Most walks skip the climb to the podium; the climb has its own tests below.
    stubReducedMotion(true);
    mocked.serve.mockImplementation(async (_id: string, pos: number) => served(pos));
    mocked.pass.mockResolvedValue({ outcome: "passed" });
    mocked.finish.mockResolvedValue({ total_points: 290, play_id: "play-1" });
  });

  it("walks a full 7-prompt round: reject, suggestion, accept, pass, finish", async () => {
    const user = userEvent.setup();
    saveMeta("play-1", { promptCount: 7, title: "Round #12" });
    renderPlay();

    // The ready card never serves before NEXT.
    expect(screen.getByText("PROMPT 1 OF 7")).toBeInTheDocument();
    expect(mocked.serve).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /take the floor/i }));
    expect(await screen.findByText("Prompt number 1")).toBeInTheDocument();
    expect(screen.getByText("[formats still in use]")).toBeInTheDocument();
    expect(mocked.serve).toHaveBeenCalledWith("play-1", 1);

    // 1: a rejection keeps the prompt open, then a typo gets a suggestion, then YES.
    mocked.answer
      .mockResolvedValueOnce({ status: "rejected", seconds_remaining: 20 })
      .mockResolvedValueOnce({ status: "suggestion", seconds_remaining: 18, suggestion: "Lincoln-Douglas", suggestion_answer_id: 9 })
      .mockResolvedValueOnce(accepted(60, "rare_rebuttal", "Lincoln-Douglas"));
    const input = screen.getByLabelText("Your answer");
    await user.type(input, "nonsense{Enter}");
    expect(await screen.findByText("Not on the list. Keep going.")).toBeInTheDocument();
    expect(screen.getByText("Prompt number 1")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "lincon douglas{Enter}");
    expect(await screen.findByText("Lincoln-Douglas")).toBeInTheDocument();
    // YES is the default: Enter takes it.
    expect(screen.getByRole("button", { name: "YES" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(mocked.answer).toHaveBeenLastCalledWith("play-1", 1, "lincon douglas", 9);
    expect(await screen.findByText("RARE REBUTTAL")).toBeInTheDocument();
    expect(screen.getByText("+60 VOTES")).toBeInTheDocument();
    expect(loadProgress("play-1")).toMatchObject({ served: 1, resolved: 1 });

    // 2: a suggestion declined, then PASS.
    await user.click(screen.getByRole("button", { name: /prompt 2\/7/i }));
    await screen.findByText("Prompt number 2");
    mocked.answer.mockResolvedValueOnce({ status: "suggestion", seconds_remaining: 18, suggestion: "Worlds", suggestion_answer_id: 3 });
    await user.type(screen.getByLabelText("Your answer"), "wrolds{Enter}");
    await user.click(await screen.findByRole("button", { name: "NO" }));
    expect(screen.queryByText("Worlds")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "PASS" }));
    expect(await screen.findByText("YIELDED THE FLOOR")).toBeInTheDocument();
    expect(mocked.pass).toHaveBeenCalledWith("play-1", 2);

    // 3..7: straight accepts.
    const tiers = [
      [85, "esoteric_theory", "ESOTERIC THEORY"],
      [10, "stock_argument", "STOCK ARGUMENT"],
      [30, "fine_point", "FINE POINT"],
      [100, "silver_bullet", "SILVER BULLET"],
      [5, "stock_argument", "STOCK ARGUMENT"],
    ] as const;
    for (let pos = 3; pos <= 7; pos++) {
      await user.click(screen.getByRole("button", { name: new RegExp(`prompt ${pos}/7`, "i") }));
      await screen.findByText(`Prompt number ${pos}`);
      const [pts, tier, label] = tiers[pos - 3];
      mocked.answer.mockResolvedValueOnce(accepted(pts, tier, `answer ${pos}`));
      await user.type(screen.getByLabelText("Your answer"), `answer ${pos}{Enter}`);
      expect(await screen.findByText(label)).toBeInTheDocument();
    }
    expect(document.querySelector(".play__bar strong")).toHaveTextContent("290");

    await user.click(screen.getByRole("button", { name: /call the vote/i }));
    expect(await screen.findByText("RESULTS PAGE 290")).toBeInTheDocument();
    expect(mocked.finish).toHaveBeenCalledWith("play-1");
    expect(mocked.serve).toHaveBeenCalledTimes(7);
  });

  it("auto-passes when the local clock runs out", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      saveMeta("play-2", { promptCount: 7 });
      mocked.serve.mockImplementation(async (_id: string, pos: number) => served(pos, { seconds_remaining: 3 }));
      mocked.pass.mockResolvedValue({ outcome: "timed_out" });
      renderPlay("play-2");
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /take the floor/i }));
      });
      expect(screen.getByText("Prompt number 1")).toBeInTheDocument();
      expect(mocked.pass).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(3_200);
      });
      expect(mocked.pass).toHaveBeenCalledWith("play-2", 1);
      expect(screen.getByText("OUT OF TIME")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("when the clock runs out, sends what is typed in the box without Enter", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      saveMeta("play-2b", { promptCount: 7 });
      mocked.serve.mockImplementation(async (_id: string, pos: number) => served(pos, { seconds_remaining: 3 }));
      mocked.answer.mockResolvedValueOnce({ status: "rejected", seconds_remaining: 0 });
      mocked.pass.mockResolvedValue({ outcome: "passed" });
      renderPlay("play-2b");
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /take the floor/i }));
      });
      await act(async () => {
        fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "half typed" } });
      });
      expect(mocked.answer).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(3_200);
      });
      expect(mocked.answer).toHaveBeenCalledWith("play-2b", 1, "half typed", undefined);
      expect(mocked.pass).toHaveBeenCalledWith("play-2b", 1);
      expect(screen.getByText("OUT OF TIME")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("on reload re-serves an open prompt but never serves an unserved one", async () => {
    saveMeta("play-3", { promptCount: 7 });
    markServing("play-3", 1);
    markResolved("play-3", 1, "fine_point", 30);
    renderPlay("play-3");
    expect(screen.getByText("PROMPT 2 OF 7")).toBeInTheDocument();
    expect(document.querySelector(".play__bar strong")).toHaveTextContent("30");
    expect(mocked.serve).not.toHaveBeenCalled();
  });

  it("on reload with an open prompt, re-serves it to pick up its running clock", async () => {
    saveMeta("play-4", { promptCount: 7 });
    markServing("play-4", 3);
    markResolved("play-4", 2, null, 0);
    renderPlay("play-4");
    expect(await screen.findByText("Prompt number 3")).toBeInTheDocument();
    expect(mocked.serve).toHaveBeenCalledWith("play-4", 3);
  });

  it("climbs to the podium after an accept, ticking the votes, before the stamp and NEXT", async () => {
    stubReducedMotion(false);
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      saveMeta("play-6", { promptCount: 7 });
      mocked.answer.mockResolvedValueOnce(accepted(60, "rare_rebuttal", "Lincoln-Douglas"));
      const { container } = renderPlay("play-6");
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /take the floor/i }));
      });
      const votes = () => Number(container.querySelector(".play__bar strong")!.textContent);
      await act(async () => {
        fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "lincon douglas" } });
        fireEvent.submit(screen.getByLabelText("Your answer").closest("form")!);
      });
      expect(container.querySelector(".climb")).not.toBeNull();
      expect(container.querySelector(".climber")).not.toBeNull();
      expect(screen.queryByRole("button", { name: /prompt 2\/7/i })).not.toBeInTheDocument();
      expect(screen.queryByText("+60 VOTES")).not.toBeInTheDocument();
      expect(votes()).toBe(0);
      await act(async () => {
        vi.advanceTimersByTime(1_500);
      });
      expect(votes()).toBeGreaterThan(0);
      expect(votes()).toBeLessThan(60);
      expect(screen.queryByRole("button", { name: /prompt 2\/7/i })).not.toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(1_700);
      });
      expect(container.querySelector(".climb")).toBeNull();
      expect(screen.getByText("RARE REBUTTAL")).toBeInTheDocument();
      expect(screen.getByText("+60 VOTES")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /prompt 2\/7/i })).toBeInTheDocument();
      expect(votes()).toBe(60);
    } finally {
      vi.useRealTimers();
    }
  });

  it("typing over a suggestion declines it and carries on in the answer box", async () => {
    const user = userEvent.setup();
    renderPlay();
    await user.click(await screen.findByRole("button", { name: /take the floor/i }));
    await screen.findByText("Prompt number 1");
    mocked.answer.mockResolvedValueOnce({ status: "suggestion", seconds_remaining: 18, suggestion: "Worlds", suggestion_answer_id: 3 });
    const input = screen.getByLabelText("Your answer");
    await user.type(input, "wrolds{Enter}");
    expect(await screen.findByRole("button", { name: "YES" })).toHaveFocus();
    await user.keyboard("x");
    expect(screen.queryByText("Worlds")).not.toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(mocked.answer).toHaveBeenCalledTimes(1);
  });

  it("a pass shows its stamp and NEXT at once, with no climb", async () => {
    stubReducedMotion(false);
    const user = userEvent.setup();
    saveMeta("play-7", { promptCount: 7 });
    const { container } = renderPlay("play-7");
    await user.click(screen.getByRole("button", { name: /take the floor/i }));
    await screen.findByText("Prompt number 1");
    await user.click(screen.getByRole("button", { name: "PASS" }));
    expect(await screen.findByText("YIELDED THE FLOOR")).toBeInTheDocument();
    expect(container.querySelector(".climb")).toBeNull();
    expect(screen.getByRole("button", { name: /prompt 2\/7/i })).toBeInTheDocument();
  });

  it("sends a finished play to its results", async () => {
    const { ApiError } = await import("../api/client");
    saveMeta("play-5", { promptCount: 7 });
    markServing("play-5", 2);
    mocked.serve.mockRejectedValue(new ApiError(409, "play_finished", "done"));
    renderPlay("play-5");
    expect(await screen.findByText(/RESULTS PAGE/)).toBeInTheDocument();
  });

  it("tells off a fishing word without sending it, then carries on after APOLOGIES", async () => {
    const user = userEvent.setup();
    saveMeta("play-8", { promptCount: 7 });
    renderPlay("play-8");
    await user.click(screen.getByRole("button", { name: /take the floor/i }));
    await screen.findByText("Prompt number 1");
    await user.type(screen.getByLabelText("Your answer"), "Sonos{Enter}");

    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText(/^Sonos\? Really\?/)).toBeInTheDocument();
    expect(mocked.answer).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Your answer")).not.toBeInTheDocument();
    expect(screen.getByText("Prompt number 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "PASS" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "APOLOGIES" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "APOLOGIES" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    const input = screen.getByLabelText("Your answer");
    expect(input).toHaveFocus();
    expect(input).toHaveValue("");

    mocked.answer.mockResolvedValueOnce(accepted(60, "rare_rebuttal", "Straw man"));
    await user.type(input, "straw man{Enter}");
    expect(mocked.answer).toHaveBeenCalledWith("play-8", 1, "straw man", undefined);
    expect(await screen.findByText("RARE REBUTTAL")).toBeInTheDocument();
  });

  it("Escape dismisses the telling-off", async () => {
    const user = userEvent.setup();
    saveMeta("play-9", { promptCount: 7 });
    renderPlay("play-9");
    await user.click(screen.getByRole("button", { name: /take the floor/i }));
    await screen.findByText("Prompt number 1");
    await user.type(screen.getByLabelText("Your answer"), "ronos{Enter}");
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Your answer")).toHaveFocus();
  });

  it("says back the word typed, with a new line each time", async () => {
    const user = userEvent.setup();
    saveMeta("play-10", { promptCount: 7 });
    renderPlay("play-10");
    await user.click(screen.getByRole("button", { name: /take the floor/i }));
    await screen.findByText("Prompt number 1");
    await user.type(screen.getByLabelText("Your answer"), "ronos{Enter}");
    expect(await screen.findByText(/^Ronos\? Really\?/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "APOLOGIES" }));
    await user.type(screen.getByLabelText("Your answer"), "Bonos{Enter}");
    expect(await screen.findByText(/^Bonos\? I see what you're doing/)).toBeInTheDocument();
    expect(screen.queryByText(/Ronos/)).not.toBeInTheDocument();
  });
});
