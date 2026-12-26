"use server";

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { guardAction } from "@/lib/action-guard";
import { enableLocalEndpoint, localServerEntry } from "@/lib/mcp/local-endpoint";

/**
 * Writes the Claude Desktop config for the user instead of asking them
 * to hand-edit JSON.
 *
 * Editing that file by hand goes wrong in ways that are hard to see and
 * hard to diagnose. The failure that prompted this: pasting the snippet
 * at the end of an existing file produced two JSON objects back to back,
 * and Claude Desktop refused to start with "Unexpected non-whitespace
 * character after JSON at position 1401" — a message that says nothing
 * about what to do. A missing comma between servers does the same, and
 * takes every other server down with it.
 *
 * So this merges programmatically: parse, add one key, re-serialise.
 * There is no way to produce invalid JSON that way, and anything already
 * in the file is preserved.
 */

export type InstallResult =
  | {
      ok: true;
      /** The file that was written. */
      configPath: string;
      /** Where the previous version was saved, if there was one. */
      backupPath: string | null;
      /** Servers now configured, so the user can see nothing was lost. */
      servers: string[];
      /** True when the file already had a seo-tool entry we replaced. */
      replaced: boolean;
    }
  | { ok: false; error: string };

/**
 * Where Claude Desktop keeps its config.
 *
 * The documented Windows path is %APPDATA%\Claude. That is wrong for the
 * Microsoft Store build, which virtualises %APPDATA% into its package
 * folder — looking in the documented place finds nothing and suggests
 * the app was never installed. Both are checked, existing files first.
 */
function candidatePaths(): string[] {
  const home = os.homedir();
  const out: string[] = [];

  if (process.platform === "win32") {
    const appData = process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
    out.push(path.join(appData, "Claude", "claude_desktop_config.json"));

    const local =
      process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    const packages = path.join(local, "Packages");
    try {
      for (const dir of fs.readdirSync(packages)) {
        if (!dir.toLowerCase().startsWith("claude")) continue;
        out.push(
          path.join(
            packages,
            dir,
            "LocalCache",
            "Roaming",
            "Claude",
            "claude_desktop_config.json",
          ),
        );
      }
    } catch {
      // No Packages directory, or not readable — the plain path stands.
    }
  } else if (process.platform === "darwin") {
    out.push(
      path.join(
        home,
        "Library",
        "Application Support",
        "Claude",
        "claude_desktop_config.json",
      ),
    );
  } else {
    out.push(path.join(home, ".config", "Claude", "claude_desktop_config.json"));
  }

  return out;
}

/** An existing file wins; otherwise the first candidate is created. */
function resolveConfigPath(): string {
  const candidates = candidatePaths();
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
}

export async function installDesktopConfig(): Promise<InstallResult> {
  await guardAction("settings");
  try {
    // Inside a container this would write to the container's own home,
    // where no chat app will ever look, and report success.
    if (fs.existsSync("/.dockerenv")) {
      return {
        ok: false,
        error:
          "This runs in Docker, which can't reach Claude Desktop's settings. Use the Claude Code tab instead, or paste the address and token above into your app.",
      };
    }

    const local = localServerEntry();
    if (!local) {
      return {
        ok: false,
        error:
          "This copy is missing the files a chat app needs to start. Update or reinstall the tool, then try again.",
      };
    }
    if (local.kind === "bridge") await enableLocalEndpoint();
    const entry = {
      command: local.command,
      args: local.args,
      cwd: local.cwd,
      env: local.env,
    };

    const configPath = resolveConfigPath();
    fs.mkdirSync(path.dirname(configPath), { recursive: true });

    let existing: Record<string, unknown> = {};
    let backupPath: string | null = null;

    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, "utf8");
      backupPath = `${configPath}.backup-${Date.now()}`;
      fs.writeFileSync(backupPath, raw);

      const trimmed = raw.trim();
      if (trimmed) {
        try {
          existing = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
          // The file is already broken — very likely by a previous
          // hand-edit. Refuse rather than overwrite settings we cannot
          // read; the backup above means nothing is lost either way.
          return {
            ok: false,
            error: `${configPath} isn't valid JSON, so your existing settings can't be read. A copy is saved at ${backupPath}. Fix or delete the file, then try again.`,
          };
        }
      }
    }

    const servers =
      (existing.mcpServers as Record<string, unknown> | undefined) ?? {};
    const replaced = Object.prototype.hasOwnProperty.call(servers, "seo-tool");
    existing.mcpServers = { ...servers, "seo-tool": entry };

    fs.writeFileSync(configPath, `${JSON.stringify(existing, null, 2)}\n`);

    // Read it back. Writing a file the app cannot parse is the exact
    // failure this exists to prevent, so it is worth proving.
    const check = JSON.parse(fs.readFileSync(configPath, "utf8")) as {
      mcpServers?: Record<string, unknown>;
    };

    return {
      ok: true,
      configPath,
      backupPath,
      servers: Object.keys(check.mcpServers ?? {}),
      replaced,
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** For apps set up by hand on an installed copy, such as Cursor. */
export async function allowLocalApps(): Promise<void> {
  await guardAction("settings");
  await enableLocalEndpoint();
}
