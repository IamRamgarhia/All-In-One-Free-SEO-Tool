import { test, expect } from "@playwright/test";

/**
 * The app shell: navigation, theme, and the two client-side behaviours
 * that were rewritten from useState+useEffect to useSyncExternalStore.
 *
 * Those rewrites are exactly the kind of change SSR smoke tests can't
 * catch — the server HTML is identical either way; what changed is
 * whether the browser flashes the wrong state before correcting itself.
 */

test.describe("shell", () => {
  test("dashboard renders and the sidebar reaches the main sections", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/SEO Tool/i);

    if (isMobile) {
      // Desktop sidebar is hidden below md; the drawer is the nav.
      await page.getByRole("button", { name: "Open menu" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
    }

    const nav = isMobile ? page.getByRole("dialog") : page.locator("aside");
    for (const label of ["Clients", "Audits", "Tasks", "All tools"]) {
      await expect(nav.getByRole("link", { name: label })).toBeVisible();
    }
  });

  test("sidebar collapse survives a reload without flashing back open", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Desktop-only control — the drawer has no collapse.");

    await page.goto("/");
    const sidebar = page.locator("aside").first();
    await expect(sidebar).toHaveClass(/w-\[260px\]/);

    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(sidebar).toHaveClass(/w-\[60px\]/);

    // The regression this guards: the old code hydrated from
    // localStorage in an effect, so on reload the sidebar rendered
    // expanded, committed, and only then snapped shut. Asserting on the
    // very first paint is what makes the difference observable.
    await page.reload();
    await expect(page.locator("aside").first()).toHaveClass(/w-\[60px\]/);
  });

  test("the top bar keeps only what every page needs; the rest moved to where it belongs", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "No desktop rail below md.");

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const header = page.locator("header").first();
    const rail = page.locator("aside").first();

    // The profile menu is the one piece of per-user chrome that stays
    // in the bar, because it is the way into everything else. Asserting
    // it is INSIDE <header> is the point — asserting it exists on the
    // page would pass with the old duplicate still at the foot of the
    // rail.
    await expect(header.getByRole("button", { name: "Profile menu" })).toBeVisible();

    // The MODE TOGGLE is no longer in the bar, and the AI spend pill is
    // not either. Both are about you and your install rather than the
    // page beneath them, and neither is touched often: a preference set
    // once, and a number you glance at. They were holding fixed width
    // above every screen.
    //
    // They moved INTO the profile menu, so this checks both halves —
    // absent from the bar, present once opened. Checking only the first
    // would pass if they had been deleted outright.
    await expect(header.getByRole("button", { name: "Guided" })).toHaveCount(0);
    await expect(header.getByText(/^\$\d/)).toHaveCount(0);

    await header.getByRole("button", { name: "Profile menu" }).click();
    await expect(page.getByText("Detail level")).toBeVisible();
    await expect(page.getByRole("button", { name: "Guided" })).toBeVisible();
    await expect(page.getByText("AI spend this month")).toBeVisible();

    // "+ Add client" left too. It is still on /clients, which had its
    // own button all along — the bar held the second copy, and the one
    // further from where anyone looks for it.
    await page.keyboard.press("Escape");
    await expect(header.getByRole("link", { name: /Add client/i })).toHaveCount(0);
    await page.goto("/clients");
    await expect(page.getByRole("link", { name: /Add client/i }).first()).toBeVisible();

    // The DOT LEGEND is not, and this assertion reversed on 19 Nov 2026.
    //
    // It was moved into the top bar because the foot of a collapsed
    // rail hid it. But the per-client tools panel renders its own copy
    // right above the column of dots it describes — so both existed,
    // and the top bar explained a colour code for dots that are not in
    // the top bar, on every page, including pages with no dots at all.
    //
    // A legend goes next to its dots. "/" has no tools panel, so there
    // is nothing here for it to explain and it should be absent
    // entirely — which is a stronger check than "not in the header",
    // because that would pass with it moved anywhere else on the page.
    await expect(page.getByText("Needs setup")).toHaveCount(0);

    // ...and neither control is duplicated in the rail. Both were in
    // two places at once before 30 Oct, with the two copies drifted
    // into different wording for the same switch.
    await expect(rail.getByText("Local user")).toHaveCount(0);
    await expect(rail.getByText(/Guided mode|Show all tools/)).toHaveCount(0);

    // The rail keeps its own route to settings, so dropping the footer
    // user block did not cost one.
    await expect(rail.getByRole("link", { name: "Settings" })).toBeVisible();
  });

  test("everything beyond the daily pages is folded under More, and still reachable", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/");
    if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
    const nav = isMobile ? page.getByRole("dialog") : page.locator("aside").first();

    await expect(nav.getByText("Backlinks & outreach")).toHaveCount(0);
    await nav.getByRole("button", { name: "More", exact: true }).click();
    if (!isMobile) await nav.getByRole("button", { name: "Backlinks & outreach" }).click();
    await nav.getByRole("link", { name: "Backlinks", exact: true }).click();
    await expect(page).toHaveURL(/\/backlinks$/);

    // You can see where you are without opening anything by hand.
    if (!isMobile) {
      await page.reload();
      await expect(nav.getByRole("link", { name: "Backlinks", exact: true })).toBeVisible();
    }
  });

  test("Use with Claude lists what to say and every tool", async ({ page }) => {
    await page.goto("/use-with-claude");
    const main = page.locator("main");
    await expect(main.getByRole("heading", { level: 1, name: /Use with Claude/ })).toBeVisible();
    await expect(main.getByRole("button", { name: /List my SEO clients/ })).toBeVisible();
    await main.getByText(/tools your chat app can call/).click();
    await expect(main.getByText("list_clients", { exact: true })).toBeVisible();
  });

  test("theme toggle cycles and persists", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");

    // Theme is a workspace setting in the database, not per-browser
    // state, so it carries over between tests. Read the current value
    // rather than assuming this test starts from "system".
    const before = await html.getAttribute("data-theme");

    const toggle = page.getByRole("button", {
      name: /Switch to (light|dark) theme|Match system theme/,
    });
    await expect(toggle).toBeVisible();
    await toggle.click();

    // Wait for the value to actually change — the server action has to
    // round-trip and revalidate before the attribute updates.
    await expect(html).not.toHaveAttribute("data-theme", before!);
    const after = await html.getAttribute("data-theme");
    expect(["light", "dark", "system"]).toContain(after);

    await page.reload();
    await expect(html).toHaveAttribute("data-theme", after!);
  });

  test("mobile drawer exposes grouped nav and filters it", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "Drawer only exists below md.");

    await page.goto("/");
    await page.getByRole("button", { name: "Open menu" }).click();
    const drawer = page.getByRole("dialog");

    // Grouped, not the old flat list of 11 hardcoded links.
    await expect(drawer.getByText("Essentials", { exact: true })).toBeVisible();

    await drawer.getByLabel("Filter navigation").fill("report");
    await expect(drawer.getByRole("link", { name: /Reports/ })).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Clients" })).toHaveCount(0);
  });
});
