export type LayoutShift = {
  startTime: number;
  value: number;
  hadRecentInput?: boolean;
};

/** Largest session score in chronological PerformanceObserver entries. */
export function clsWindow(shifts: LayoutShift[]): number {
  let start = 0;
  let last = 0;
  let score = 0;
  let best = 0;
  for (const { startTime, value, hadRecentInput } of shifts) {
    if (hadRecentInput || !Number.isFinite(startTime) || !Number.isFinite(value) || value <= 0) continue;
    if (!score || startTime - last >= 1000 || startTime - start >= 5000) {
      start = startTime;
      score = 0;
    }
    last = startTime;
    score += value;
    best = Math.max(best, score);
  }
  return best;
}
