import { expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { clients, keywords, serpScreenshots } from "@/db/schema";

const canAccessClient = vi.hoisted(() => vi.fn(async (_id: number) => false));
vi.mock("@/lib/client-scope", () => ({ canAccessClient }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));

const { default: SerpPage } = await import("./[id]/serp/page");
const { default: ScreenshotsPage } = await import("./[id]/screenshots/page");
const { GET } = await import("../screenshots/[id]/route");

it("does not show another client's results pages by their address", async () => {
  const client = db.insert(clients).values({ name: "a", url: "https://a.example" }).returning().get();
  const kw = db.insert(keywords).values({ clientId: client.id, query: "q" }).returning().get();
  const shot = db.insert(serpScreenshots).values({ keywordId: kw.id, filePath: __filename }).returning().get();
  const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
  const open = () => GET(new Request("http://localhost/"), params(shot.id));

  await expect(SerpPage(params(kw.id))).rejects.toThrow("not found");
  await expect(ScreenshotsPage(params(kw.id))).rejects.toThrow("not found");
  expect((await open()).status).toBe(404);
  expect(canAccessClient).toHaveBeenLastCalledWith(client.id);

  canAccessClient.mockResolvedValue(true);
  expect((await open()).status).toBe(200);
  await expect(SerpPage(params(kw.id))).resolves.toBeTruthy();
});
