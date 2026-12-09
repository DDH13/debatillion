import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { AscentScene } from "./AscentScene";
import { AscentRail } from "./AscentRail";

const offset = (c: HTMLElement) => Number(c.querySelector(".ascent__world")!.getAttribute("data-offset"));

describe("AscentScene", () => {
  it("shows the floor at the start and the sky at the top", () => {
    const { container, rerender } = render(<AscentScene progress={0} />);
    expect(offset(container)).toBe(432);
    rerender(<AscentScene progress={0.25} />);
    expect(offset(container)).toBe(324);
    rerender(<AscentScene progress={1} />);
    expect(offset(container)).toBe(0);
  });

  it("gets the gallery waving as the score climbs", () => {
    const { container, rerender } = render(<AscentScene progress={0} />);
    expect(container.querySelectorAll(".fan.is-waving")).toHaveLength(0);
    rerender(<AscentScene progress={0.4} />);
    const some = container.querySelectorAll(".fan.is-waving").length;
    expect(some).toBeGreaterThan(0);
    rerender(<AscentScene progress={0.9} />);
    expect(container.querySelectorAll(".fan.is-waving").length).toBe(container.querySelectorAll(".fan").length);
  });

  it("only lets the fireworks off near the top", () => {
    const { container, rerender } = render(<AscentScene progress={0.8} />);
    expect(container.querySelector(".fireworks")).toBeNull();
    rerender(<AscentScene progress={0.95} />);
    expect(container.querySelector(".fireworks")).not.toBeNull();
  });
});

describe("AscentRail", () => {
  it("reports the votes as a meter and lights the zones passed", () => {
    const { getByRole, container } = render(<AscentRail total={290} max={700} />);
    const meter = getByRole("meter");
    expect(meter).toHaveAttribute("aria-valuenow", "290");
    expect(meter).toHaveAccessibleName("290 of 700 votes");
    const lit = [...container.querySelectorAll(".rail__label.is-lit")].map((e) => e.textContent);
    expect(lit).toEqual(["FLOOR", "GALLERY", "RAFTERS"]);
    expect(container.querySelector(".rail__votes")).toHaveTextContent("290");
  });

  it("lights nothing before the first vote", () => {
    const { container } = render(<AscentRail total={0} max={700} />);
    expect(container.querySelectorAll(".rail__label.is-lit")).toHaveLength(0);
  });
});
