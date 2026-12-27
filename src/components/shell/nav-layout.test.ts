import { describe, expect, it } from "vitest";
import { NAV_ITEMS, NEEDS_AI_GROUP_ID, navLayout } from "./nav-items";

const all = (l: ReturnType<typeof navLayout>) =>
  [l.main, ...l.more, l.account].flatMap((g) => g.items.map((i) => i.href)).sort();

describe("the menu", () => {
  it("loses nothing, whatever is connected", () => {
    const every = NAV_ITEMS.map((i) => i.href).sort();
    expect(all(navLayout({ aiReady: true }))).toEqual(every);
    expect(all(navLayout({ aiReady: false }))).toEqual(every);
    expect(all(navLayout({ aiReady: false, chatApp: true }))).toEqual(every);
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
