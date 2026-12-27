import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import path from "node:path";

/**
 * Two faults a person notices and a status code does not: a screen that
 * slides sideways on a phone, and a page React had to rebuild because the
 * server and the browser rendered different text (#418).
 *
 * The browser runs in a time zone and locale the server is not using.
 * With both the same, every date mismatch passes.
 */
test.use({ timezoneId: "Pacific/Auckland", locale: "de-DE" });

const DB = path.resolve(process.cwd(), ".e2e/e2e.db");
const CLIENT = "E2E Every Screen Ltd With A Fairly Long Name";
let id = 0;

test.beforeAll(() => {
  const db = new Database(DB);
  const now = Math.floor(Date.now() / 1000);
  db.prepare("DELETE FROM clients WHERE name = ?").run(CLIENT);
  id = Number(
    db
      .prepare(
        "INSERT INTO clients (name, url, created_at, updated_at) VALUES (?, ?, ?, ?)",
      )
      .run(CLIENT, "https://e2e-every-screen.invalid", now, now).lastInsertRowid,
  );
  db.prepare(
    "INSERT INTO tool_runs (tool_id, client_id, label, input_json, created_at) VALUES ('indexnow', ?, 'E2E run', '{}', ?)",
  ).run(id, now);
  db.close();
});

test.afterAll(() => {
  const db = new Database(DB);
  db.pragma("foreign_keys = ON");
  db.prepare("DELETE FROM tool_runs WHERE client_id = ?").run(id);
  db.prepare("DELETE FROM clients WHERE id = ?").run(id);
  db.close();
});

const SCREENS = [
  "/",
  "/about",
  "/clients",
  "/clients/:id",
  "/clients/:id/onboarding",
  "/tasks",
  "/reports",
  "/guest-posts/c/:id",
  "/history",
  "/news",
  "/ai-visibility/c/:id",
  "/keywords/c/:id",
  "/settings/edge",
  "/settings/google",
  "/settings/health",
  "/settings/install",
  "/tools",
  "/tools/indexnow",
];

for (const screen of SCREENS) {
  test(`${screen} fits and renders once`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
    await page.goto(screen.replace(":id", String(id)));
    await expect(page.locator("main h1").first()).toBeVisible();
    // Hydration has finished once the client-only text has replaced the
    // server's; networkidle is the closest signal every page shares.
    await page.waitForLoadState("networkidle");

    const extra = await page
      .locator("main")
      .first()
      .evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(extra, `${screen} is ${extra}px too wide`).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}

test("the way back from a client's tool page leads somewhere", async ({ page }) => {
  await page.goto(`/keywords/c/${id}`);
  await page.getByRole("link", { name: "← All clients" }).click();
  await expect(page).toHaveURL(/\/keywords$/);
  await expect(page.locator("main h1").first()).toBeVisible();
});
