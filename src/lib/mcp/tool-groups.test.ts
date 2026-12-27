import { describe, expect, it } from "vitest";
import { MCP_TOOL_GROUPS } from "./tool-groups";

describe("the Use with Claude page", () => {
  it("shows every tool the server offers, once, and no others", async () => {
    const { MCP_TOOL_LIST } = await import("./server");
    const shown = MCP_TOOL_GROUPS.flatMap((g) => g.tools).sort();
    expect(shown).toEqual(MCP_TOOL_LIST.map((t) => t.name).sort());
  });
});
