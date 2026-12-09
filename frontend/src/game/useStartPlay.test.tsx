import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";

vi.mock("../api/endpoints", () => ({
  api: {
    startUnlimited: vi.fn(async () => ({ play_id: "u1", round: { prompt_count: 7 }, counts_for_streak: false })),
  },
}));

import { api } from "../api/endpoints";
import { Unlimited } from "../pages/Unlimited";

function PlayStub() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>back</button>;
}

describe("starting a play", () => {
  it("replaces the start page in history, so Back doesn't start another play", async () => {
    render(
      <MemoryRouter initialEntries={["/", "/unlimited"]} initialIndex={1}>
        <Routes>
          <Route path="/" element={<p>HOME</p>} />
          <Route path="/unlimited" element={<Unlimited />} />
          <Route path="/play/:playId" element={<PlayStub />} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "back" }));
    expect(await screen.findByText("HOME")).toBeInTheDocument();
    expect(api.startUnlimited).toHaveBeenCalledTimes(1);
  });
});
