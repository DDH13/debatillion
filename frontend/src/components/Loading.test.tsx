import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Loading } from "./Loading";

describe("Loading", () => {
  it("shows a WSDC round: three speakers at each bench, taking turns in order", () => {
    const { container } = render(<Loading text="THE SPEAKER CALLS…" />);
    expect(screen.getByRole("status")).toHaveTextContent("THE SPEAKER CALLS…");
    expect(screen.getByText("PROPOSITION")).toBeInTheDocument();
    expect(screen.getByText("OPPOSITION")).toBeInTheDocument();
    const prop = [...container.querySelectorAll(".debater--prop")];
    const opp = [...container.querySelectorAll(".debater--opp")];
    expect(prop).toHaveLength(3);
    expect(opp).toHaveLength(3);
    // Speaking order alternates: Prop 1, Opp 1, Prop 2, Opp 2, Prop 3, Opp 3.
    const turn = (el: Element) => Number((el as HTMLElement).dataset.turn);
    expect(prop.map(turn)).toEqual([0, 2, 4]);
    expect(opp.map(turn)).toEqual([1, 3, 5]);
    expect(container.querySelector(".debate")).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps the default text", () => {
    render(<Loading />);
    expect(screen.getByRole("status")).toHaveTextContent("CALLING THE HOUSE TO ORDER…");
  });
});
