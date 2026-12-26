/**
 * How a chat app on this computer starts talking to this app.
 *
 * Two shapes, because there are two kinds of install:
 *
 *   source   a checkout with node_modules. The chat app launches
 *            scripts/mcp-server.ts through tsx, straight on the database.
 *   bridge   the installer and prebuilt download, which ship neither tsx
 *            nor the TypeScript sources. The chat app launches
 *            scripts/mcp-bridge.mjs, which forwards to /api/mcp.
 *
 * Offering the source entry on an installed copy is why Claude Desktop
 * could never connect there: every file it named was missing.
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { dataDir } from "@/lib/data-dir";
import { getSetting, setSetting } from "@/lib/settings-store";

export type LocalServerEntry = {
  kind: "source" | "bridge";
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
};

function endpointFile(): string {
  return path.resolve(dataDir(), "mcp-endpoint.json");
}

/** Null when this install has neither way in. */
export function localServerEntry(): LocalServerEntry | null {
  const root = process.cwd();
  const at = (...parts: string[]) => path.join(/* turbopackIgnore: true */ root, ...parts);

  // Every path absolute, and tsconfig and the database named outright.
  // Claude Desktop does not run the server in the cwd the config asks for.
  const tsx = at("node_modules", "tsx", "dist", "cli.mjs");
  const server = at("scripts", "mcp-server.ts");
  if (fs.existsSync(tsx) && fs.existsSync(server)) {
    return {
      kind: "source",
      command: process.execPath,
      args: [tsx, "--tsconfig", at("tsconfig.json"), server],
      cwd: root,
      env: {
        SEO_DB_PATH: path.resolve(process.env.SEO_DB_PATH ?? at("data.db")),
        SEO_DATA_DIR: path.resolve(dataDir()),
      },
    };
  }

  const bridge = at("scripts", "mcp-bridge.mjs");
  if (fs.existsSync(bridge)) {
    return {
      kind: "bridge",
      command: process.execPath,
      args: [bridge, endpointFile()],
      cwd: root,
      env: {},
    };
  }
  return null;
}

function writeEndpoint(token: string): void {
  const url = `http://127.0.0.1:${process.env.PORT || 3000}/api/mcp`;
  fs.writeFileSync(endpointFile(), `${JSON.stringify({ url, token }, null, 2)}\n`, {
    mode: 0o600,
  });
}

/** Has someone let apps on this computer connect? */
export function localEndpointEnabled(): boolean {
  return fs.existsSync(endpointFile());
}

/**
 * Lets the bridge in. Called only when the user asks for it.
 *
 * Issues a new token each time. The bridge reads the file on every call,
 * so a working setup carries on, and pressing the button again is how a
 * leaked token is replaced.
 */
export async function enableLocalEndpoint(): Promise<void> {
  const token = `seo_mcp_local_${randomBytes(32).toString("hex")}`;
  await setSetting("mcp.local_token", token);
  writeEndpoint(token);
}

/** At boot: the port can change between runs, so rewrite the address. */
export async function refreshLocalEndpoint(): Promise<void> {
  if (!localEndpointEnabled()) return;
  const token = await getSetting<string>("mcp.local_token");
  if (token) writeEndpoint(token);
}
