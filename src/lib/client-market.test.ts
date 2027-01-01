import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clientMetricSnapshots, clients, keywordRankings, keywords } from "@/db/schema";
import { changeClientMarket, measuredFollowers } from "./client-market";

/**
 * Correcting a client's country has to reach the keywords tracked under the
 * old one, or every rank check goes on asking the wrong country.
 */

let id: number;

function track(query: string, country: string, language: string, measured = false) {
  const kw = db.insert(keywords).values({ clientId: id, query, country, language }).returning().get();
  if (measured) db.insert(keywordRankings).values({ keywordId: kw.id, position: 4 }).run();
}

function markets() {
  const rows = db.select().from(keywords).where(eq(keywords.clientId, id)).all();
  return Object.fromEntries(rows.map((k) => [k.query, `${k.country}/${k.language}`]));
}

const readings = () => db.select().from(keywordRankings).all().length;

beforeEach(() => {
  db.delete(clients).run();
  id = db.insert(clients).values({ name: "A", url: "https://a.example", country: "US", language: "en" })
    .returning().get().id;
  track("new", "US", "en");
  track("measured", "US", "en", true);
  track("chosen", "DE", "de", true);
});

describe("changing a client's market", () => {
  it("saves it, with the country's own language when none is given", async () => {
    await changeClientMarket(id, { country: "ro" });
    expect(db.select().from(clients).where(eq(clients.id, id)).get())
      .toMatchObject({ country: "RO", language: "ro" });
  });

  it("moves keywords that have no readings, and leaves the rest alone", async () => {
    await changeClientMarket(id, { country: "RO", language: "ro" });
    expect(markets()).toEqual({ new: "RO/ro", measured: "US/en", chosen: "DE/de" });
    expect(readings()).toBe(2);
  });

  it("moves measured keywords when asked, without their old readings", async () => {
    // A US position followed by a Romanian one would be reported as a drop.
    expect(await measuredFollowers({ id, country: "US", language: "en" })).toBe(1);
    await changeClientMarket(id, { country: "RO", language: "ro" }, true);
    expect(markets()).toEqual({ new: "RO/ro", measured: "RO/ro", chosen: "DE/de" });
    expect(readings()).toBe(1);
  });

  it("forgets the old market's totals along with its readings", async () => {
    // "Lost 6 top-10 keywords" is an alert and a line in the PDF report.
    const totals = () => db.select().from(clientMetricSnapshots).get();
    db.insert(clientMetricSnapshots)
      .values({ clientId: id, kind: "baseline", top10Count: 8, avgRankX100: 400, healthScore: 70 })
      .run();
    await changeClientMarket(id, { country: "RO" });
    expect(totals()).toMatchObject({ top10Count: 8 });
    await changeClientMarket(id, { country: "US" });
    await changeClientMarket(id, { country: "DE" }, true);
    expect(totals()).toMatchObject({ top10Count: null, avgRankX100: null, healthScore: 70 });
  });

  it("changes nothing when the market is the same or was not submitted", async () => {
    await changeClientMarket(id, { country: "US", language: "en" }, true);
    await changeClientMarket(id, { country: "", language: "" }, true);
    expect(markets()).toEqual({ new: "US/en", measured: "US/en", chosen: "DE/de" });
    expect(readings()).toBe(2);
  });

  it("follows a change of language alone", async () => {
    await changeClientMarket(id, { country: "US", language: "es" });
    expect(markets().new).toBe("US/es");
  });
});
