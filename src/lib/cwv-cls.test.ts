import { describe, expect, it } from "vitest";
import { clsWindow } from "./cwv-cls";

describe("local CLS", () => {
  it("returns zero without unexpected shifts", () => {
    expect(clsWindow([])).toBe(0);
    expect(clsWindow([{ startTime: 10, value: 0.2, hadRecentInput: true }])).toBe(0);
  });

  it("keeps the largest session and splits at a one-second gap", () => {
    expect(clsWindow([
      { startTime: 100, value: 0.1 },
      { startTime: 1100, value: 0.12 },
      { startTime: 2099, value: 0.08 },
      { startTime: 3099, value: 0.05 },
    ])).toBeCloseTo(0.2);
  });

  it("starts a new session exactly five seconds after the first shift", () => {
    const shifts = [100, 1000, 1900, 2800, 3700, 4600, 5099, 5100].map(
      (startTime) => ({ startTime, value: 0.02 }),
    );
    expect(clsWindow(shifts)).toBeCloseTo(0.14);
  });

  it("does not let input-related shifts bridge sessions", () => {
    expect(clsWindow([
      { startTime: 0, value: 0.08 },
      { startTime: 600, value: 0.4, hadRecentInput: true },
      { startTime: 1200, value: 0.09 },
    ])).toBeCloseTo(0.09);
  });
});
