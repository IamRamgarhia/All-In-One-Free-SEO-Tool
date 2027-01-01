import { beforeEach, expect, it, vi } from "vitest";

let saved: string | null = null;
vi.mock("./settings-store", () => ({ getSetting: async () => saved }));

const { selectedModelFor } = await import("./selected-model");

beforeEach(() => {
  saved = null;
});

it("uses the model chosen in Settings", async () => {
  saved = "claude-sonnet-5";
  expect(await selectedModelFor("anthropic")).toBe("claude-sonnet-5");
});

it("lets a screen's own picker win", async () => {
  saved = "claude-sonnet-5";
  expect(await selectedModelFor("anthropic", " claude-opus-5 ")).toBe("claude-opus-5");
});

it("falls back to the provider's default when nothing valid is saved", async () => {
  expect(await selectedModelFor("anthropic")).toBe("claude-haiku-4-5");
  saved = "gemini-2.5-pro";
  expect(await selectedModelFor("anthropic", " ")).toBe("claude-haiku-4-5");
});
