import { render } from "@testing-library/react";
import { ChamberScene } from "./ChamberScene";

describe("ChamberScene", () => {
  it("seats a WSDC round: three speakers a side at their desks, rising in speaking order", () => {
    const { container } = render(<ChamberScene />);
    const turns = (side: string) =>
      [...container.querySelectorAll(`.debater--${side}`)].map((g) => Number(g.getAttribute("data-turn")));

    expect(turns("prop")).toEqual([0, 2, 4]);
    expect(turns("opp")).toEqual([1, 3, 5]);
    expect(container.querySelectorAll(".desk")).toHaveLength(2);
    expect(container.querySelector(".desk--prop")?.textContent).toBe("PROPOSITION");
    expect(container.querySelector(".desk--opp")?.textContent).toBe("OPPOSITION");
    expect(container.querySelectorAll(".adjudicator")).toHaveLength(3);
    // the old parliament benches are gone
    expect(container.querySelector(".member")).toBeNull();
    expect(container.querySelector(".scene")?.getAttribute("aria-hidden")).toBe("true");
  });
});
