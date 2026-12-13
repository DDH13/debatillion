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
      prompts: vi.fn(),
      prompt: vi.fn(),
      createPrompt: vi.fn(),
      updatePrompt: vi.fn(),
      deletePrompt: vi.fn(),
      createAnswer: vi.fn(),
      updateAnswer: vi.fn(),
      deleteAnswer: vi.fn(),
      importCsv: vi.fn(),
      previewSheet: vi.fn(),
      applySheet: vi.fn(),
    },
  };
});

import { ADMIN_KEY, adminApi } from "../../api/admin";
import { Admin } from "./Admin";

const mocked = adminApi as unknown as Record<keyof typeof adminApi, ReturnType<typeof vi.fn>>;

const summary: AdminPromptSummary = {
  id: 1,
  text: "Name a logical fallacy",
  status: "approved",
  answer_count: 2,
  played: false,
  responses: 0,
  passes: 0,
  timeouts: 0,
};

function detail(over: Partial<AdminPrompt> = {}): AdminPrompt {
  return {
    id: 1,
    text: "Name a logical fallacy",
    rules_note: null,
    status: "approved",
    min_sample: 30,
    played: false,
    responses: 0,
    passes: 0,
    timeouts: 0,
    answers: [
      { id: 10, display_text: "Straw man", prior_count: 10, points: null, count: 0, suggested_points: null, is_gem: false, trivia: null, aliases: ["strawman"], played: true },
      { id: 11, display_text: "Ad hominem", prior_count: 8, points: null, count: 0, suggested_points: null, is_gem: true, trivia: "Against the person", aliases: [], played: false },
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
    mocked.prompts.mockResolvedValue([summary]);
    mocked.prompt.mockResolvedValue(detail());
  });

  it("asks for the key, then lists prompts and opens one", async () => {
    const user = userEvent.setup();
    renderAdmin();
    await user.type(screen.getByLabelText("Admin key"), "sekrit");
    await user.click(screen.getByRole("button", { name: "Unlock" }));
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

  it("sets and clears an answer's fixed points", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.updateAnswer.mockImplementation(async (id: number, data: object) => ({ ...detail().answers[0], id, ...data }));
    renderAdmin("/admin?prompt=1");

    const points = await screen.findByLabelText("Straw man points");
    const score = screen.getByLabelText("Straw man score");
    expect(score).toBeEnabled();
    await user.selectOptions(points, "85");
    expect(score).toBeDisabled(); // the starting popularity isn't used for a fixed answer
    await user.click(screen.getByRole("button", { name: "Save Straw man" }));
    expect(mocked.updateAnswer).toHaveBeenLastCalledWith(10, { points: 85 });
    await waitFor(() => expect(screen.getByRole("button", { name: "Save Straw man" })).toBeDisabled());

    await user.selectOptions(points, "Popularity");
    await user.click(screen.getByRole("button", { name: "Save Straw man" }));
    expect(mocked.updateAnswer).toHaveBeenLastCalledWith(10, { points: null });
  });

  it("gives a new answer fixed points when the prompt's answers have them", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    mocked.prompt.mockResolvedValue(detail({ answers: [{ ...detail().answers[0], points: 30 }] }));
    renderAdmin("/admin?prompt=1");
    expect(await screen.findByLabelText("New points")).toHaveValue("85");
  });

  it("shows how many players gave each answer and adopts the tier they suggest", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    const [straw, ad] = detail().answers;
    mocked.prompt.mockResolvedValue(
      detail({
        responses: 40,
        passes: 3,
        timeouts: 1,
        answers: [
          { ...straw, points: 85, count: 4, suggested_points: 60 },
          { ...ad, points: 85, count: 30, suggested_points: 10 },
        ],
      }),
    );
    mocked.updateAnswer.mockImplementation(async (id: number, data: object) => ({ ...straw, points: 85, count: 4, suggested_points: 60, id, ...data }));
    renderAdmin("/admin?prompt=1");

    const stats = await screen.findByLabelText("Player activity");
    expect(stats).toHaveTextContent(/Answered\s*40/);
    expect(stats).toHaveTextContent(/Passed\s*3/);
    expect(stats).toHaveTextContent(/Timed out\s*1/);
    expect(screen.getByText("· 75%")).toBeInTheDocument(); // 30 of 40

    // Sorting by players puts the most given first.
    const order = () => screen.getAllByLabelText(/ answer$/).map((el) => (el as HTMLInputElement).value);
    expect(order()).toEqual(["Straw man", "Ad hominem", ""]);
    await user.click(screen.getByRole("button", { name: /Players/ }));
    expect(order()).toEqual(["Ad hominem", "Straw man", ""]);

    await user.click(screen.getByRole("button", { name: "Use 60 points for Straw man" }));
    expect(screen.getByLabelText("Straw man points")).toHaveValue("60");
    expect(screen.queryByRole("button", { name: "Use 60 points for Straw man" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save Straw man" }));
    expect(mocked.updateAnswer).toHaveBeenCalledWith(10, { points: 60 });
  });

  it("sorts prompts by how many players answered them", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.prompts.mockResolvedValue([
      { ...summary, id: 1, text: "Quiet prompt", responses: 2 },
      { ...summary, id: 2, text: "Busy prompt", responses: 90, passes: 4 },
    ]);
    renderAdmin();
    const names = async () => (await screen.findAllByRole("listitem")).map((li) => li.textContent);
    expect((await names())[0]).toMatch(/^Quiet prompt/);
    await user.selectOptions(screen.getByLabelText("Sort prompts"), "Most answered");
    expect((await names())[0]).toMatch(/^Busy prompt.*90 played · 4 skipped/);
  });

  it("adds an answer and shows conflicts inline", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.createAnswer.mockRejectedValueOnce(new ApiError(409, "alias_conflict", "'strawman' already matches the answer 'Straw man'"));
    renderAdmin("/admin?prompt=1");

    await user.type(await screen.findByLabelText("New answer"), "Strawman");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText(/already matches the answer 'Straw man'/)).toBeInTheDocument();
    expect(mocked.createAnswer).toHaveBeenCalledWith(1, {
      display_text: "Strawman",
      points: null,
      prior_count: 0,
      is_gem: false,
      trivia: null,
      aliases: [],
    });
  });

  it("previews a Google Sheet tab, then imports the changes", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    const link = "https://docs.google.com/spreadsheets/d/abc/edit?gid=7#gid=7";
    mocked.previewSheet.mockResolvedValue({
      question: "Name a logical fallacy",
      created: 1,
      updated: 1,
      unchanged: 1,
      short_names: false,
      warnings: ["line 5: 'Strawman' repeats line 2; its aliases were merged into it"],
      rows: [
        { line: 2, answer: "Strawman", existing: "Straw man", points: 30, aliases: [], trivia: null, action: "update" },
        { line: 3, answer: "Ad hominem", existing: null, points: 85, aliases: [], trivia: null, action: "unchanged" },
        { line: 4, answer: "Red herring", existing: null, points: 10, aliases: ["red-herring"], trivia: "Fishy", action: "create" },
      ],
    });
    mocked.applySheet.mockResolvedValue({ answers_created: 1, aliases_created: 2, warnings: [] });
    renderAdmin("/admin?prompt=1");

    await user.type(await screen.findByLabelText("Google Sheet link"), link);
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(mocked.previewSheet).toHaveBeenCalledWith(1, link);
    expect(await screen.findByText(/1 note about the sheet/)).toBeInTheDocument();
    // Unchanged rows are hidden until asked for.
    expect(screen.getByText("Red herring")).toBeInTheDocument();
    expect(screen.queryByText("Ad hominem", { selector: "td" })).toBeNull();
    await user.click(screen.getByLabelText("Show unchanged rows"));
    expect(screen.getByText("Ad hominem", { selector: "td" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Import 2 changes" }));
    expect(mocked.applySheet).toHaveBeenCalledWith(1, [
      { text: "Straw man", points: 30, aliases: [], trivia: null },
      { text: "Ad hominem", points: 85, aliases: [], trivia: null },
      { text: "Red herring", points: 10, aliases: ["red-herring"], trivia: "Fishy" },
    ]);
    expect(await screen.findByText(/Imported: 1 new answer, 1 updated, 1 unchanged/)).toBeInTheDocument();
    expect(mocked.prompt).toHaveBeenCalledTimes(2); // reloaded after the import
    expect(localStorage.getItem("debatillion.sheetLink.1")).toBe(link); // remembered for next time
  });

  it("imports a big tab in parts", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    const rows = Array.from({ length: 450 }, (_, i) => ({
      line: i + 2, answer: `Answer ${i}`, existing: null, points: 85, aliases: [], trivia: null, action: "create" as const,
    }));
    mocked.previewSheet.mockResolvedValue({ question: "Q", created: 450, updated: 0, unchanged: 0, short_names: false, warnings: [], rows });
    mocked.applySheet.mockImplementation(async (_: number, part: unknown[]) => ({ answers_created: part.length, aliases_created: 0, warnings: [] }));
    renderAdmin("/admin?prompt=1");
    await user.type(await screen.findByLabelText("Google Sheet link"), "https://docs.google.com/spreadsheets/d/abc");
    await user.click(screen.getByRole("button", { name: "Preview" }));
    await user.click(await screen.findByRole("button", { name: "Import 450 changes" }));
    expect(await screen.findByText(/Imported: 450 new answers/)).toBeInTheDocument();
    expect(mocked.applySheet.mock.calls.map((c) => c[1].length)).toEqual([200, 200, 50]);
  });

  it("explains why a sheet couldn't be read", async () => {
    localStorage.setItem(ADMIN_KEY, "sekrit");
    const user = userEvent.setup();
    mocked.previewSheet.mockRejectedValue(
      new ApiError(422, "invalid_sheet", "Google wouldn't share that sheet.", { errors: [] }),
    );
    renderAdmin("/admin?prompt=1");
    await user.type(await screen.findByLabelText("Google Sheet link"), "https://docs.google.com/spreadsheets/d/abc");
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("Google wouldn't share that sheet.")).toBeInTheDocument();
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
    await user.click(await screen.findByText("Import from a CSV file instead"));
    await user.upload(screen.getByLabelText(/Choose file/), new File([csv], "answers.csv", { type: "text/csv" }));
    expect(await screen.findByText("A fishy distraction")).toBeInTheDocument();
    expect(mocked.importCsv).toHaveBeenLastCalledWith(1, csv, true);

    await user.click(screen.getByRole("button", { name: "Import 2 changes" }));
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
    await user.click(await screen.findByText("Import from a CSV file instead"));
    await user.click(screen.getByText("…or paste CSV"));
    await user.type(screen.getByLabelText("CSV text"), "a,1{enter}b,2{enter}c,x");
    await user.click(screen.getByRole("button", { name: "Preview CSV" }));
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
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(mocked.createPrompt).toHaveBeenCalledWith({
      text: "Name a famous debate",
      rules_note: null,
      status: "draft",
      min_sample: 30,
    });
    expect(await screen.findByText("Prompt #5")).toBeInTheDocument();
  });

  it("goes back to the key gate when the key is rejected", async () => {
    localStorage.setItem(ADMIN_KEY, "wrong");
    mocked.prompts.mockRejectedValueOnce(new ApiError(403, "http_403", "Admin key required"));
    renderAdmin();
    expect(await screen.findByText(/That key was rejected/)).toBeInTheDocument();
    expect(localStorage.getItem(ADMIN_KEY)).toBeNull();
  });
});
