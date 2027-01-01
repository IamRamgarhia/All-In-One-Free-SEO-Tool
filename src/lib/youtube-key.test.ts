import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { auditYouTube } from "./youtube-audit";
import { searchYouTube } from "./youtube-research";

beforeEach(() => void vi.stubEnv("YOUTUBE_API_KEY", undefined));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("uses a key from the environment for the video audit too", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "env-key");
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: unknown) => {
    asked.push(String(input));
    return new Response("", { status: 500 });
  });
  await auditYouTube({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }).catch(() => {});
  expect(asked[0]).toContain("googleapis.com");
  expect(asked[0]).toContain("env-key");
});

it("says where the key is added", async () => {
  expect(await searchYouTube({ query: "x" })).toEqual({
    ok: false,
    error: expect.stringContaining("on the YouTube keyword research page"),
  });
});
