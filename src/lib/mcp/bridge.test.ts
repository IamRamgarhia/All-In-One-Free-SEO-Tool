import { afterEach, describe, expect, it } from "vitest";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

/** The process Claude Desktop launches on an installed copy. */

const BRIDGE = join(process.cwd(), "scripts/mcp-bridge.mjs");
let child: ChildProcessWithoutNullStreams | null = null;
let server: Server | null = null;
let dir = "";

function start(endpoint: { url: string; token: string }) {
  dir = mkdtempSync(join(tmpdir(), "seo-bridge-"));
  const file = join(dir, "mcp-endpoint.json");
  writeFileSync(file, JSON.stringify(endpoint));
  child = spawn(process.execPath, [BRIDGE, file]);
  const lines = createInterface({ input: child.stdout });
  return (msg: object) =>
    new Promise<Record<string, unknown>>((resolve) => {
      lines.once("line", (l) => resolve(JSON.parse(l)));
      child!.stdin.write(`${JSON.stringify(msg)}\n`);
    });
}

afterEach(() => {
  child?.kill();
  server?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("mcp-bridge", () => {
  it("passes a call through with the token", async () => {
    let seen = "";
    server = createServer((req, res) => {
      seen = req.headers.authorization ?? "";
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [] } }));
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    const call = start({ url: `http://127.0.0.1:${port}/api/mcp`, token: "t" });
    expect(await call({ jsonrpc: "2.0", id: 1, method: "tools/list" })).toMatchObject({
      result: { tools: [] },
    });
    expect(seen).toBe("Bearer t");
  });

  it("completes the handshake with the app closed, and says so on a call", async () => {
    // Port 9 (discard): nothing listens there.
    const call = start({ url: "http://127.0.0.1:9/api/mcp", token: "t" });
    const hello = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect(hello).toHaveProperty("result.serverInfo.name", "seo-tool");
    const answer = await call({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "list_clients" },
    });
    expect(answer).toHaveProperty("result.isError", true);
    expect(JSON.stringify(answer)).toContain("isn't running");
  });

  it("ships in the installer payload", () => {
    const build = readFileSync(join(process.cwd(), "scripts/build-payload.mjs"), "utf8");
    expect(build).toContain('"scripts/mcp-bridge.mjs"');
  });
});
