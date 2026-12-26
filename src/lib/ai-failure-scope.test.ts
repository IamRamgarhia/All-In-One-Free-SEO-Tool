import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Why an AI call failed has to reach the action that made it.
 *
 * It was kept in React's cache(), which forgets everything outside a page
 * render, so in server actions the reason was always lost and every tool
 * showed a generic line instead of the fix.
 */
let request: object | null = null;
vi.mock("next/headers", () => ({
  headers: () => {
    if (!request) throw new Error("outside a request scope");
    return request;
  },
}));
vi.mock("./api-keys", () => ({
  getCallableProvider: async () => null,
  backupProvider: async () => null,
  getApiKey: async () => null,
  getOllamaUrl: async () => null,
}));

import { callAI, lastAiFailure } from "./ai-call";

beforeEach(() => {
  request = null;
});

describe("lastAiFailure", () => {
  it("gives the reason back to the same request, and to no other", async () => {
    const mine = {};
    request = mine;
    expect(await callAI({ system: "s", user: "u" })).toBeNull();
    expect(lastAiFailure()?.message).toMatch(/No AI is set up/);
    request = {};
    expect(lastAiFailure()).toBeNull();
    request = mine;
    expect(lastAiFailure()).not.toBeNull();
  });

  it("does not break a call made outside a request", async () => {
    expect(await callAI({ system: "s", user: "u" })).toBeNull();
    expect(lastAiFailure()).toBeNull();
  });
});
