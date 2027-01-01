import { afterEach, beforeEach, expect, it, vi } from "vitest";

const job = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./report-mailer", () => ({ tickPageMonitorRunner: job }));
const { schedulerStatus, tickScheduler } = await import("./scheduler");
const { setSetting } = await import("./settings-store");

const MIN = 60_000;
const start = new Date("2026-06-01T00:00:00Z").getTime();
const monitor = async () => (await schedulerStatus()).find((s) => s.id === "page_monitor")!;
const tickAt = async (minutes: number) => {
  vi.setSystemTime(start + minutes * MIN);
  await tickScheduler();
  return job.mock.calls.length;
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Only the page monitor is due, however late a test ticks.
  for (const { id } of await schedulerStatus())
    if (id !== "page_monitor") await setSetting(`scheduler.${id}.finished_at`, start + 24 * 60 * MIN);
  for (const key of ["started_at", "finished_at", "failed_at", "failures"])
    await setSetting(`scheduler.page_monitor.${key}`, null);
  job.mockReset();
});
afterEach(() => vi.useRealTimers());

it("tries a failed job again after the backoff, and does not show it as running", async () => {
  job.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
  expect(await tickAt(0)).toBe(1);
  expect(await monitor()).toMatchObject({ running: false, lastError: "offline" });
  expect(await tickAt(4)).toBe(1);
  expect(await tickAt(6)).toBe(2);
  // The second failure waits ten minutes.
  expect(await tickAt(12)).toBe(2);
  expect(await tickAt(17)).toBe(3);
  expect(await monitor()).toMatchObject({ running: false, lastError: null });
});

it("waits from the moment of the failure, not from the start of a long run", async () => {
  job.mockImplementationOnce(async () => {
    vi.setSystemTime(start + 90 * MIN);
    throw new Error("offline");
  });
  expect(await tickAt(0)).toBe(1);
  expect(await tickAt(92)).toBe(1);
  expect(await tickAt(96)).toBe(2);
});

it("still leaves alone a run that another process has not finished", async () => {
  await setSetting("scheduler.page_monitor.failed_at", start - 10 * MIN);
  await setSetting("scheduler.page_monitor.started_at", start);
  expect(await tickAt(30)).toBe(0);
  expect(await monitor()).toMatchObject({ running: true });
  expect(await tickAt(121)).toBe(1);
});
