import { describe, it, expect } from "vitest";
import { ZONES, ascentProgress, railPosition, sceneLevel, zoneAt, zoneSpan } from "./ascent";

describe("ascent: the backdrop's climb", () => {
  it("starts on the floor and tops out at the sky", () => {
    expect(ascentProgress(0, 700)).toBe(0);
    expect(ascentProgress(700, 700)).toBe(1);
    expect(ascentProgress(900, 700)).toBe(1);
  });

  it("is safe with no maximum or a negative total", () => {
    expect(ascentProgress(10, 0)).toBe(0);
    expect(ascentProgress(-5, 700)).toBe(0);
  });

  it("moves ordinary totals off the floor", () => {
    expect(ascentProgress(290, 700)).toBeCloseTo(0.644, 3);
    expect(zoneAt(ascentProgress(290, 700)).key).toBe("rafters");
    expect(zoneAt(ascentProgress(60, 700)).key).toBe("gallery");
  });

  it("names a zone for every point of the climb, in order", () => {
    expect(ZONES.map((z) => z.key)).toEqual(["floor", "gallery", "rafters", "tower", "sky"]);
    expect(zoneAt(0).key).toBe("floor");
    expect(zoneAt(0.9).key).toBe("sky");
    expect(zoneAt(1).key).toBe("sky");
  });
});

describe("ascent: rail and scene positions", () => {
  it("gives each zone an equal band of the rail", () => {
    expect(railPosition(0)).toBe(0);
    expect(railPosition(0.25)).toBeCloseTo(0.2);
    expect(railPosition(0.5)).toBeCloseTo(0.4);
    expect(railPosition(0.72)).toBeCloseTo(0.6);
    expect(railPosition(0.9)).toBeCloseTo(0.8);
    expect(railPosition(1)).toBe(1);
  });

  it("shows one zone's screen at each zone's start and holds on the sky", () => {
    expect(sceneLevel(0)).toBe(0);
    expect(sceneLevel(0.25)).toBeCloseTo(1);
    expect(sceneLevel(0.375)).toBeCloseTo(1.5);
    expect(sceneLevel(0.9)).toBeCloseTo(4);
    expect(sceneLevel(1)).toBe(4);
  });

  it("never runs backwards as progress grows", () => {
    let prev = -1;
    for (let p = 0; p <= 1.0001; p += 0.01) {
      const s = zoneSpan(p);
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
  });
});
