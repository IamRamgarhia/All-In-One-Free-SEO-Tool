import { expect, it, vi } from "vitest";

vi.mock("@/lib/api-keys", () => ({
  getApiKey: async () => "key",
  getOllamaUrl: async () => null,
}));
let saved = "claude-sonnet-5";
vi.mock("@/lib/settings-store", () => ({ getSetting: async () => saved }));

const { POST } = await import("./route");

const test = (provider = "anthropic") =>
  POST(new Request("http://localhost/api/test-provider", {
    method: "POST",
    body: JSON.stringify({ provider }),
  })).then((r) => r.json());

it("tests the model chosen in Settings, and reports why it failed", async () => {
  // It tested the default model, so it said the key worked while every
  // feature was failing on the chosen one.
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchMock = vi.fn(async (_url: string, _init: { body: string }) =>
    new Response("model is not available", { status: 404 }));
  vi.stubGlobal("fetch", fetchMock);

  expect(await test()).toMatchObject({ ok: false, status: 404, error: "model is not available" });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe("claude-sonnet-5");
});

it("tries the chosen Gemini model first", async () => {
  saved = "gemini-2.5-pro";
  const fetchMock = vi.fn(async (_url: string) => new Response("no", { status: 401 }));
  vi.stubGlobal("fetch", fetchMock);
  await test("gemini");
  expect(fetchMock.mock.calls[0][0]).toContain("/gemini-2.5-pro:");
});
