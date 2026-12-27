import Database from "better-sqlite3";
import { expect, test } from "@playwright/test";

/** The card shows on the dashboard, closes for good, and the menu keeps the form. */
const NAME = "Feedback card fixture";
function setUp(withClient: boolean) {
  const db = new Database(".e2e/e2e.db");
  db.prepare("DELETE FROM workspace_settings WHERE key = 'support.feedback_card_hidden'").run();
  db.prepare("DELETE FROM clients WHERE name = ?").run(NAME);
  // The dashboard asks only once there is something to have an opinion on.
  if (withClient) {
    db.prepare("INSERT INTO clients (name, url, niche) VALUES (?, 'https://example.com', 'blog')").run(NAME);
  }
  db.close();
}

const isHidden = () => {
  const db = new Database(".e2e/e2e.db", { readonly: true });
  const row = db
    .prepare("SELECT 1 FROM workspace_settings WHERE key = 'support.feedback_card_hidden'")
    .get();
  db.close();
  return row !== undefined;
};

test.describe("feedback", () => {
  test.beforeEach(() => setUp(true));
  test.afterAll(() => setUp(false));

  test("the card opens a form that leads to GitHub, and stays closed", async ({ page }) => {
    await page.goto("/");
    const card = page.getByRole("region", { name: "Help improve this tool" });
    await card.getByRole("button", { name: "Tell us" }).click();
    await expect(page.getByText("Write one line to continue")).toBeVisible();
    await page.getByText("Something small").click();
    await page.getByLabel("In one line").fill("Bigger buttons");
    const href = await page.getByRole("link", { name: "Continue on GitHub" }).getAttribute("href");
    const url = new URL(href!);
    expect(url.pathname).toMatch(/\/issues\/new$/);
    expect(url.searchParams.get("title")).toBe("[Small] Bigger buttons");
    expect(url.searchParams.get("body")).toContain("Screen: /");
    await page.keyboard.press("Escape");

    await card.getByRole("button", { name: /close/i }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(isHidden).toBe(true);
    await page.reload();
    await expect(page.locator("main h1").first()).toBeVisible();
    await expect(card).toHaveCount(0);
  });

  test("the profile menu opens it from any screen", async ({ page }) => {
    await page.goto("/tools");
    await page.locator("header").getByRole("button", { name: /profile|account/i }).click();
    await page.getByRole("button", { name: "Report or suggest something" }).click();
    await expect(page.getByLabel("In one line")).toBeVisible();
    await expect(page.getByText("this screen (/tools)")).toBeVisible();
  });
});
