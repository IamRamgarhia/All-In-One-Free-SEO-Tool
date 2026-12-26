/** The first-use browser download (issues #37, #69, #76). */
import { EventEmitter } from "node:events";
import type { spawn } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";

const HERE = __filename; // any file that exists stands in for playwright's cli

function fakeSpawn() {
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
  });
  const run = vi.fn(() => child);
  return { child, run, asSpawn: run as unknown as typeof spawn };
}

describe("startBrowserInstall", () => {
  beforeEach(() => {
    delete (globalThis as { __browserInstall?: unknown }).__browserInstall;
    vi.resetModules();
  });

  it("starts one download, however many callers ask", async () => {
    const { startBrowserInstall } = await import("./browser-install");
    const { run, asSpawn } = fakeSpawn();
    expect(startBrowserInstall(asSpawn, HERE).status).toBe("running");
    expect(startBrowserInstall(asSpawn, HERE).status).toBe("running");
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]).toEqual([
      process.execPath,
      [HERE, "install", "chromium"],
      expect.anything(),
    ]);
  });

  it("says why it failed, and tries again on the next call", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const m = await import("./browser-install");
    const first = fakeSpawn();
    m.startBrowserInstall(first.asSpawn, HERE);
    first.child.stderr.emit("data", Buffer.from("Downloading\nENOSPC: disk full"));
    first.child.emit("close", 1);
    expect(m.browserInstallState()).toEqual({ status: "failed", detail: "ENOSPC: disk full" });

    const second = fakeSpawn();
    expect(m.startBrowserInstall(second.asSpawn, HERE).status).toBe("running");
    second.child.emit("close", 0);
    expect(m.browserInstallState().status).toBe("done");
  });

  it("fails at once when playwright itself is missing", async () => {
    const m = await import("./browser-install");
    const { run, asSpawn } = fakeSpawn();
    expect(m.startBrowserInstall(asSpawn, "/no/such/cli.js").status).toBe("failed");
    expect(run).not.toHaveBeenCalled();
  });
});
