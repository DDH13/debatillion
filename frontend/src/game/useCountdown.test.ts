import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCountdown } from "./useCountdown";

describe("useCountdown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => vi.useRealTimers());

  it("counts down to the local deadline and fires onExpire once", () => {
    const onExpire = vi.fn();
    const { result } = renderHook(() => useCountdown(10_000, 25, onExpire));
    expect(result.current.secondsLeft).toBeCloseTo(10, 0);
    expect(result.current.fraction).toBeCloseTo(0.4, 1);
    act(() => vi.advanceTimersByTime(5_000));
    expect(result.current.secondsLeft).toBeCloseTo(5, 0);
    expect(result.current.urgent).toBe(true);
    act(() => vi.advanceTimersByTime(6_000));
    expect(result.current.secondsLeft).toBe(0);
    expect(result.current.expired).toBe(true);
    act(() => vi.advanceTimersByTime(2_000));
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("is idle without a deadline", () => {
    const onExpire = vi.fn();
    const { result } = renderHook(() => useCountdown(null, 25, onExpire));
    act(() => vi.advanceTimersByTime(30_000));
    expect(result.current.expired).toBe(false);
    expect(onExpire).not.toHaveBeenCalled();
  });

  it("fires immediately when the deadline is already past", () => {
    const onExpire = vi.fn();
    renderHook(() => useCountdown(-1, 25, onExpire));
    act(() => vi.advanceTimersByTime(150));
    expect(onExpire).toHaveBeenCalledTimes(1);
  });
});
