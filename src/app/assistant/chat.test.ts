import { expect, it, vi } from "vitest";

const callAIResult = vi.hoisted(() =>
  vi.fn(async (_opts: { user: string }) => ({ ok: true as const, text: "reply" })),
);
vi.mock("@/lib/ai-call", () => ({ callAIResult }));
vi.mock("@/lib/action-guard", () => ({ guardAction: async () => {} }));
vi.mock("@/lib/api-keys", () => ({
  getCallableProvider: async () => "anthropic",
  getOllamaUrl: async () => null,
}));

const { chat } = await import("./actions");

it("keeps the newest messages of a long conversation", async () => {
  // callAIResult keeps the first 50,000 characters, which in a long chat
  // cut off the question being asked.
  const old = Array.from({ length: 20 }, (_, i) => [
    { role: "user" as const, content: `question ${i}` },
    { role: "assistant" as const, content: "x".repeat(3200) },
  ]).flat();
  expect(await chat([...old, { role: "user", content: "the last question" }]))
    .toMatchObject({ ok: true, reply: "reply", provider: "Anthropic" });

  const sent = callAIResult.mock.lastCall![0].user;
  expect(sent.length).toBeLessThan(50_000);
  expect(sent.endsWith("User: the last question")).toBe(true);
  expect(sent).toContain("question 19");
  expect(sent).not.toContain("question 0\n");
});
