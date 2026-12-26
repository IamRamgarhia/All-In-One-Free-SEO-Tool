#!/usr/bin/env node
/**
 * Connects a chat app that launches a process (Claude Desktop, Cursor) to
 * the running SEO tool.
 *
 *   node mcp-bridge.mjs <path to mcp-endpoint.json>
 *
 * No dependencies: this ships in the installer, which has no tsx and no
 * TypeScript sources. It reads JSON-RPC lines on stdin and posts each to
 * /api/mcp. The endpoint file holds the address and token, and is read on
 * every call because the port can change when the app restarts.
 *
 * Nothing but protocol messages may go to stdout.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const endpointFile = process.argv[2];
if (!endpointFile) {
  console.error("usage: mcp-bridge.mjs <path to mcp-endpoint.json>");
  process.exit(1);
}
const cacheFile = `${endpointFile}.tools-cache`;

const NOT_RUNNING =
  "The SEO tool isn't running. Open it on this computer, then try again.";

let userAgent = "local chat app";
let protocolVersion = null;
/** Requests in flight, so a cancel reaches the one it names. */
const inFlight = new Map();

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);

async function forward(msg, signal) {
  let endpoint;
  try {
    endpoint = JSON.parse(readFileSync(endpointFile, "utf8"));
  } catch {
    throw new Error(
      "The SEO tool hasn't been set up for this. In the tool, open Settings → AI connection and connect this app again.",
    );
  }
  let res;
  try {
    res = await fetch(endpoint.url, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${endpoint.token}`,
        "user-agent": userAgent,
        ...(protocolVersion ? { "mcp-protocol-version": protocolVersion } : {}),
      },
      body: JSON.stringify(msg),
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new Error(NOT_RUNNING);
  }
  const text = await res.text();
  if (res.status === 401) {
    throw new Error(
      "The SEO tool refused this connection. In the tool, open Settings → AI connection and connect this app again.",
    );
  }
  if (!res.ok) {
    let reason = text.slice(0, 300);
    try {
      const body = JSON.parse(text);
      reason = body.error?.message ?? body.error ?? reason;
    } catch {
      // Not JSON; the raw text will do.
    }
    throw new Error(`The SEO tool answered ${res.status}: ${reason}`);
  }
  return text ? JSON.parse(text) : null;
}

/**
 * What to say when the app is closed.
 *
 * A chat app starts this at its own startup and drops a server that fails
 * the handshake until it is restarted. So the handshake and the tool list
 * are answered without the app, and only a tool call reports the problem.
 */
function offlineReply(msg, message) {
  const reply = (result) => ({ jsonrpc: "2.0", id: msg.id, result });
  if (msg.method === "initialize") {
    return reply({
      protocolVersion: msg.params?.protocolVersion ?? "2025-06-18",
      capabilities: { tools: {}, prompts: {} },
      serverInfo: { name: "seo-tool", version: "0.1.0" },
    });
  }
  if (msg.method === "ping") return reply({});
  if (msg.method === "prompts/list") return reply({ prompts: [] });
  if (msg.method === "tools/list") {
    try {
      return reply(JSON.parse(readFileSync(cacheFile, "utf8")));
    } catch {
      // Never listed yet; fall through to the error.
    }
  }
  if (msg.method === "tools/call") {
    return reply({ isError: true, content: [{ type: "text", text: message }] });
  }
  return { jsonrpc: "2.0", id: msg.id, error: { code: -32000, message } };
}

async function handle(msg) {
  if (msg.method === "notifications/cancelled") {
    inFlight.get(msg.params?.requestId)?.abort();
    return;
  }
  if (msg.method === "initialize") {
    const info = msg.params?.clientInfo;
    // Header values are Latin-1 only; a name outside it would throw.
    const name = [info?.name, info?.version].filter(Boolean).join(" ");
    if (name) userAgent = name.replace(/[^\x20-\x7e]/g, "?");
  }

  const isRequest = msg.id !== undefined && msg.id !== null;
  const controller = new AbortController();
  if (isRequest) inFlight.set(msg.id, controller);
  try {
    const answer = await forward(msg, controller.signal);
    if (!isRequest || !answer) return;
    if (msg.method === "initialize") {
      protocolVersion = answer.result?.protocolVersion ?? null;
    }
    if (msg.method === "tools/list" && answer.result) {
      try {
        writeFileSync(cacheFile, JSON.stringify(answer.result));
      } catch {
        // Only a convenience for the next start.
      }
    }
    send(answer);
  } catch (err) {
    if (!isRequest || controller.signal.aborted) return;
    send(offlineReply(msg, err.message));
  } finally {
    if (isRequest) inFlight.delete(msg.id);
  }
}

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    console.error("ignored a line that is not JSON");
    return;
  }
  void handle(msg);
});
lines.on("close", () => process.exit(0));
