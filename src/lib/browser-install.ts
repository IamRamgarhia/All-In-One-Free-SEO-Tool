/**
 * Downloads the headless browser the first time something needs it.
 *
 * The Windows installer and the macOS/Linux download both leave Chromium
 * out, and the installer's own notes said "Playwright downloads it on
 * first use". It does not: Playwright throws. So every rank check on
 * those installs ended in a message asking for a terminal command, or for
 * a launcher button the installer does not have (issues #37, #69, #76).
 *
 * One download at a time per process. The caller is told it has started
 * rather than being held for the minutes it takes.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export type BrowserInstallState = {
  status: "idle" | "running" | "done" | "failed";
  detail: string | null;
};

// Next can load this module once per route bundle; the download must not
// start once per copy.
const g = globalThis as unknown as { __browserInstall?: BrowserInstallState };
const state: BrowserInstallState = (g.__browserInstall ??= {
  status: "idle",
  detail: null,
});

export function browserInstallState(): BrowserInstallState {
  return { ...state };
}

/**
 * Playwright prints progress as it downloads, then unpacks in silence for
 * under a minute. Longer than this with no output means it is stuck:
 * Playwright before 1.60 hung forever while unpacking on Node 24.16+, and
 * the app went on saying "downloading now".
 */
const STALL_MS = 10 * 60_000;

function playwrightCli(): string {
  return path.join(process.cwd(), "node_modules", "playwright", "cli.js");
}

/**
 * Start the download, or report the one already running.
 *
 * A failed download is retried on the next call: the usual causes (no
 * connection, a full disk) are ones the user fixes and then tries again.
 */
export function startBrowserInstall(
  run: typeof spawn = spawn,
  cli: string = playwrightCli(),
): BrowserInstallState {
  if (state.status === "running") return browserInstallState();
  if (!existsSync(cli)) {
    state.status = "failed";
    state.detail = "the browser driver is missing from this install";
    return browserInstallState();
  }

  state.status = "running";
  state.detail = null;
  let tail = "";
  const fail = (why: string) => {
    state.status = "failed";
    state.detail = why;
    console.error("[browser-install] failed:", why);
  };
  try {
    // process.execPath, not "node": the Windows app carries its own Node
    // and there may be none on PATH.
    const child = run(process.execPath, [cli, "install", "chromium"], {
      cwd: process.cwd(),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    // Set on a stall, so the killed child closing late cannot overwrite the
    // state of the retry that has started since.
    let abandoned = false;
    let stalled: ReturnType<typeof setTimeout> | undefined;
    const watch = () => {
      clearTimeout(stalled);
      stalled = setTimeout(() => {
        abandoned = true;
        fail("the download stopped responding");
        child.kill();
      }, STALL_MS);
      stalled.unref?.();
    };
    watch();
    const keep = (d: Buffer) => {
      tail = (tail + d.toString()).slice(-400);
      watch();
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.on("error", (err) => {
      clearTimeout(stalled);
      fail(err.message);
    });
    child.on("close", (code) => {
      clearTimeout(stalled);
      if (abandoned || state.status !== "running") return;
      if (code === 0) state.status = "done";
      else fail(tail.trim().split("\n").pop() || `exit code ${code}`);
    });
  } catch (err) {
    fail((err as Error).message);
  }
  return browserInstallState();
}

const SCOPE =
  "(Only rank checks, SERP scraping and screenshots need it — audits and content tools work without it.)";

export function browserDownloadingMessage(): string {
  return (
    "The headless browser is downloading now (about 170 MB, one time only). " +
    `Try again in a few minutes. ${SCOPE}`
  );
}
