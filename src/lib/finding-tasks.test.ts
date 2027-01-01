import { getTableColumns } from "drizzle-orm";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { tasks } from "@/db/schema";
import { sqlite } from "@/db/client";
import { insertFindingTasks } from "./finding-tasks";

vi.hoisted(() => {
  vi.stubEnv("SEO_DB_PATH", ":memory:");
});

const columns = Object.values(getTableColumns(tasks)).map((column) => column.name);
sqlite.exec(`CREATE TABLE tasks (${columns.join(", ")})`);

beforeEach(() => {
  sqlite.exec("DELETE FROM tasks");
});

afterAll(() => {
  sqlite.close();
  vi.unstubAllEnvs();
});

const audit = { title: "Audit ticket", sourceRef: "audit:broken_link" };
const agent = { title: "Agent ticket", source: "agent", sourceRef: "agent:broken_link" };

it.each([[audit, agent], [agent, audit]])("keeps the original open ticket: %o", (first, second) => {
  insertFindingTasks(1, [first]);
  expect(insertFindingTasks(1, [second])).toBe(0);
  expect(insertFindingTasks(2, [second])).toBe(1);
  expect(sqlite.prepare("SELECT client_id AS client, source_ref AS ref FROM tasks ORDER BY rowid").all()).toEqual([
    { client: 1, ref: first.sourceRef },
    { client: 2, ref: second.sourceRef },
  ]);
});

it("counts only fresh types toward the agent cap", () => {
  insertFindingTasks(1, [{ ...audit, status: "in_progress" }]);
  const fresh = { ...agent, sourceRef: "agent:missing_title" };
  expect(insertFindingTasks(1, [agent, fresh, { ...agent, sourceRef: "agent:missing_h1" }], 1)).toBe(1);
  expect(sqlite.prepare("SELECT source_ref FROM tasks ORDER BY rowid").pluck().all()).toEqual([
    audit.sourceRef, fresh.sourceRef,
  ]);
});

it.each(["done", "skipped"] as const)("allows a recurring finding after a task is %s", (status) => {
  insertFindingTasks(1, [{ ...agent, status }]);
  expect(insertFindingTasks(1, [agent, audit])).toBe(1);
});
