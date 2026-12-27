import { describe, expect, it } from "vitest";
import { NAV_ITEMS, NEEDS_ACCOUNT_GROUP_ID, NEEDS_AI_GROUP_ID, navLayout } from "./nav-items";

const SEARCH = { accounts: [], search: ["results", "google-page", "ranks"] as const };

const all = (l: ReturnType<typeof navLayout>) =>
  [l.main, ...l.more, l.account].flatMap((g) => g.items.map((i) => i.href)).sort();

describe("the menu", () => {
  it("loses nothing once search works, whatever else is connected", () => {
    const every = NAV_ITEMS.map((i) => i.href).sort();
    const connected = SEARCH;
    expect(all(navLayout({ aiReady: true, connected }))).toEqual(every);
    expect(all(navLayout({ aiReady: false, connected }))).toEqual(every);
    expect(all(navLayout({ aiReady: false, chatApp: true, connected }))).toEqual(every);
  });

  it("leaves out only the pages that read Google live when nothing can", () => {
    const shown = new Set(all(navLayout({ aiReady: true })));
    expect(NAV_ITEMS.map((i) => i.href).filter((h) => !shown.has(h))).toEqual([
      "/local-rank",
      "/local-grid",
    ]);
  });

  it("folds pages that need an account into one group, and back again", () => {
    const off = navLayout({ aiReady: true }).more.find((g) => g.id === NEEDS_ACCOUNT_GROUP_ID);
    expect(off?.items.map((i) => i.href)).toContain("/cannibalization");
    const on = navLayout({ aiReady: true, connected: { accounts: ["gsc"], search: [] } });
    expect(on.more.some((g) => g.id === NEEDS_ACCOUNT_GROUP_ID)).toBe(false);
  });

  it("keeps the always-visible list short", () => {
    expect(navLayout({ aiReady: true }).main.items.length).toBeLessThanOrEqual(8);
  });

  it("moves pages that need AI out of the way, and back again", () => {
    const off = navLayout({ aiReady: false });
    const blocked = off.more.find((g) => g.id === NEEDS_AI_GROUP_ID);
    expect(blocked?.items.map((i) => i.href)).toContain("/seo-chat");
    expect(off.main.items.map((i) => i.href)).not.toContain("/seo-chat");

    const on = navLayout({ aiReady: true });
    expect(on.more.some((g) => g.id === NEEDS_AI_GROUP_ID)).toBe(false);
    expect(on.main.items.map((i) => i.href)).toContain("/seo-chat");
  });

  it("never hides the pages you use to connect AI", () => {
    const off = navLayout({ aiReady: false });
    const shown = [...off.main.items, ...off.account.items].map((i) => i.href);
    expect(shown).toEqual(expect.arrayContaining(["/use-with-claude", "/connect", "/settings"]));
  });

  it("puts the chat app page second once one is connected", () => {
    expect(navLayout({ aiReady: false, chatApp: true }).main.items[1].href).toBe("/use-with-claude");
  });
});
