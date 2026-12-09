import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ApiError } from "../../api/client";
import type { AdminPrompt, AdminPromptSummary } from "../../api/types";

vi.mock("../../api/admin", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/admin")>();
  return {
    ...actual,
    adminApi: {
      packs: vi.fn(),
      prompts: vi.fn(),
      prompt: vi.fn(),
      createPrompt: vi.fn(),
      updatePrompt: vi.fn(),
      deletePrompt: vi.fn(),
      createAnswer: vi.fn(),
      updateAnswer: vi.fn(),
      deleteAnswer: vi.fn(),
      importCsv: vi.fn(),
    },
  };
});

import { ADMIN_KEY, adminApi } from "../../api/admin";
import { Admin } from "./Admin";

const mocked = adminApi as unknown as Record<keyof typeof adminApi, ReturnType<typeof vi.fn>>;

const summary: AdminPromptSummary = {
  id: 1,
  text: "Name a logical fallacy",
  pack_slug: "fallacies",
  status: "approved",
  answer_count: 2,
  played: false,
};

function detail(over: Partial<AdminPrompt> = {}): AdminPrompt {
  return {
    id: 1,
    text: "Name a logical fallacy",
    rules_note: null,
    pack_slug: "fallacies",
    status: "approved",
    min_sample: 30,
    played: false,
    answers: [
      { id: 10, display_text: "Straw man", prior_count: 10, is_gem: false, trivia: null, aliases: ["strawman"], played: true },
      { id: 11, display_text: "Ad hominem", prior_count: 8, is_gem: true, trivia: "Against the person", aliases: [], played: false },
    ],
    ...over,
  };
}

function renderAdmin(path = "/admin") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin" element={<Admin />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("admin console", () => {
  beforeEach(() => {
    for (const fn of Object.values(mocked)) fn.mockReset();
    mocked.packs.mockResolvedValue([{ slug: "fallacies", title: "Fallacies", description: null, prompt_count: 1 }]);
    mocked.prompts.mockResolvedValue([summary]);
    mocked.prompt.mockResolvedValue(detail());
  });

  it("asks for the key, then lists prompts and opens one", async () => {
    const user = userEvent.setup();
    renderAdmin();
    await user.type(screen.getByLabelText("Admin key"), "sekrit");
    await user.click(screen.getByRole("button", { name: "UNLOCK" }));
    expect(localStorage.getItem(ADMIN_KEY)).toBe("sekrit");

    await user.click(await screen.findByRole("button", { name: /Name a logical fallacy/ }));
    expect(await screen.findByDisplayValue("Straw man")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Against the person")).toBeInTheDocument();
    expect(mocked.prompt).toHaveBeenCalledWith(1);
    // Played answers can't be deleted.
    expect(screen.getByRole("button", { name: "Delete Straw man" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete Ad hominem" })).toBeEnabled();
  });

  it("saves only the changed fields of an answer", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.updateAnswer.mockImplementation(async (id: number, data: object) => ({ ...detail().answers[0], id, ...data }));
    renderAdmin("/admin?prompt=1");

    const score = await screen.findByLabelText("Straw man score");
    const save = screen.getByRole("button", { name: "Save Straw man" });
    expect(save).toBeDisabled();
    await user.clear(score);
    await user.type(score, "12");
    await user.click(save);
    expect(mocked.updateAnswer).toHaveBeenCalledWith(10, { prior_count: 12 });
    await waitFor(() => expect(save).toBeDisabled());
  });

  it("adds an answer and shows conflicts inline", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.createAnswer.mockRejectedValueOnce(new ApiError(409, "alias_conflict", "'strawman' already matches the answer 'Straw man'"));
    renderAdmin("/admin?prompt=1");

    await user.type(await screen.findByLabelText("New answer"), "Strawman");
    await user.click(screen.getByRole("button", { name: "+ ADD" }));
    expect(await screen.findByText(/already matches the answer 'Straw man'/)).toBeInTheDocument();
    expect(mocked.createAnswer).toHaveBeenCalledWith(1, {
      display_text: "Strawman",
      prior_count: 0,
      is_gem: false,
      trivia: null,
      aliases: [],
    });
  });

  it("previews a CSV, then imports it", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.importCsv
      .mockResolvedValueOnce({
        dry_run: true,
        created: 1,
        updated: 1,
        unchanged: 0,
        rows: [
          { line: 1, answer: "STRAWMAN", score: 12, trivia: null, action: "update", existing: "Straw man" },
          { line: 2, answer: "Red herring", score: 5, trivia: "A fishy distraction", action: "create", existing: null },
        ],
      })
      .mockResolvedValueOnce({ dry_run: false, created: 1, updated: 1, unchanged: 0, rows: [] });
    renderAdmin("/admin?prompt=1");

    const csv = "STRAWMAN,12\nRed herring,5,A fishy distraction\n";
    await user.upload(await screen.findByLabelText(/CHOOSE FILE/), new File([csv], "answers.csv", { type: "text/csv" }));
    expect(await screen.findByText("A fishy distraction")).toBeInTheDocument();
    expect(mocked.importCsv).toHaveBeenLastCalledWith(1, csv, true);

    await user.click(screen.getByRole("button", { name: "IMPORT 2 CHANGES" }));
    expect(await screen.findByText(/Imported: 1 new, 1 updated/)).toBeInTheDocument();
    expect(mocked.importCsv).toHaveBeenLastCalledWith(1, csv, false);
    expect(mocked.prompt).toHaveBeenCalledTimes(2); // reloaded after the import
  });

  it("lists the bad lines of a rejected CSV", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.importCsv.mockRejectedValueOnce(
      new ApiError(422, "invalid_csv", "bad", { errors: [{ line: 3, message: "score must be a whole number ≥ 0, got 'x'" }] }),
    );
    renderAdmin("/admin?prompt=1");
    await user.click(await screen.findByText("…or paste CSV"));
    await user.type(screen.getByLabelText("CSV text"), "a,1{enter}b,2{enter}c,x");
    await user.click(screen.getByRole("button", { name: "PREVIEW" }));
    const alert = await screen.findByText(/Fix these lines/);
    expect(within(alert.parentElement!).getByText(/Line 3: score must be/)).toBeInTheDocument();
  });

  it("creates a prompt", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.createPrompt.mockResolvedValueOnce(detail({ id: 5, text: "Name a famous debate", answers: [] }));
    mocked.prompt.mockResolvedValue(detail({ id: 5, text: "Name a famous debate", answers: [] }));
    renderAdmin("/admin?prompt=new");
    await user.type(await screen.findByLabelText("Prompt"), "Name a famous debate");
    await user.click(screen.getByRole("button", { name: "CREATE" }));
    expect(mocked.createPrompt).toHaveBeenCalledWith({
      text: "Name a famous debate",
      rules_note: null,
      pack_slug: null,
      status: "draft",
      min_sample: 30,
    });
    expect(await screen.findByText("PROMPT #5")).toBeInTheDocument();
  });

  it("goes back to the key gate when the key is rejected", async () => {
    localStorage.setItem(ADMIN_KEY, "wrong");
    mocked.prompts.mockRejectedValueOnce(new ApiError(403, "http_403", "Admin key required"));
    renderAdmin();
    expect(await screen.findByText(/That key was rejected/)).toBeInTheDocument();
    expect(localStorage.getItem(ADMIN_KEY)).toBeNull();
  });
});
