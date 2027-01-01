import { beforeEach, expect, it, vi } from "vitest";

/** The chat screens go through callAIVision, so it must send the chosen model. */

let provider = "anthropic";
const callAnthropic = vi.fn(async (_: { model?: string }) => "reply");
const callOpenAICompat = vi.fn(async (_: { model?: string }) => "reply");
const callAI = vi.fn(async (_: Record<string, unknown>) => "reply");

vi.mock("./settings-store", () => ({ getSetting: async () => "claude-sonnet-5" }));
vi.mock("./api-keys", () => ({
  getApiKey: async () => "key",
  getCallableProvider: async () => provider,
  getOllamaUrl: async () => null,
}));
vi.mock("./ai-usage", () => ({
  checkMonthlyCap: async () => ({ capped: false }),
  logAiCall: async () => {},
}));
vi.mock("./providers/anthropic", () => ({ callAnthropic }));
vi.mock("./providers/openai-compat", () => ({ callOpenAICompat }));
vi.mock("./ai-call", () => ({ callAI }));

const { callAIVision } = await import("./ai-vision");
const ask = { system: "s", messages: [{ role: "user" as const, content: "hi" }] };

beforeEach(() => {
  provider = "anthropic";
  vi.clearAllMocks();
});

it("uses the model saved in Settings, or the one picked on the screen", async () => {
  await callAIVision(ask);
  expect(callAnthropic.mock.lastCall?.[0].model).toBe("claude-sonnet-5");
  await callAIVision({ ...ask, modelOverride: "claude-opus-5" });
  expect(callAnthropic.mock.lastCall?.[0].model).toBe("claude-opus-5");
});

it("sends OpenAI the picked model, and never another provider's", async () => {
  provider = "openai";
  await callAIVision({ ...ask, modelOverride: "gpt-4o" });
  expect(callOpenAICompat.mock.lastCall?.[0].model).toBe("gpt-4o");
  await callAIVision(ask);
  expect(callOpenAICompat.mock.lastCall?.[0].model).toBe("gpt-4o-mini");
});

it("keeps the picked provider and model for text-only providers", async () => {
  await callAIVision({
    ...ask,
    providerOverride: "groq",
    modelOverride: "llama-3.1-8b-instant",
  });
  expect(callAI.mock.lastCall?.[0]).toMatchObject({
    providerOverride: "groq",
    modelOverride: "llama-3.1-8b-instant",
  });
});
