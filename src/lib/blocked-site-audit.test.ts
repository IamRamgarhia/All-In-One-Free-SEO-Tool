/**
 * A real site's firewall answered the crawler with 403 once. The tool graded
 * the block page: 40/100, "missing meta description", "only 5 words".
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkPage, runAudit } from "./audit";
import { staleAuditDate } from "./ai-summary";
import { groupIssues } from "./report-generator";
import { findingsToTasks } from "./audit-to-task";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(403, { "content-type": "text/html" });
    res.end("<html><body>Access to this page denied</body></html>");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => new Promise((r) => server.close(r)));

describe("a site that blocks the crawler", () => {
  it("is reported as not checked, never scored", async () => {
    const r = await runAudit(base, { maxPages: 3, maxDepth: 1, allowPrivateHosts: true });
    expect(r.pagesCrawled).toBe(0);
    expect(r.findings.map((f) => f.type)).toEqual(["fetch_failed"]);
    expect(r.findings[0].message).toContain("HTTP 403");
  }, 30_000);

  it("reports an error page's status and nothing about its content", () => {
    const { findings } = checkPage({
      url: "https://x.com/a", finalUrl: "https://x.com/a", status: 404, html: "<p>gone</p>",
      headers: new Headers(), responseTimeMs: 10, redirectHops: 0,
    });
    expect(findings.map((f) => f.type)).toEqual(["bad_status"]);
  });
});

describe("what the client reads", () => {
  it("lists an issue once, with its pages", () => {
    const one = { type: "long_title", severity: "medium", message: "m" };
    const groups = groupIssues([
      { ...one, url: "/a" }, { ...one, url: "/b" }, { ...one, url: "/b" },
      { ...one, type: "no_https", url: "/a" },
    ]);
    expect(groups.map((g) => [g.type, g.urls])).toEqual([
      ["long_title", ["/a", "/b"]],
      ["no_https", ["/a"]],
    ]);
  });

  it("does not claim a score for a period with no audit", () => {
    const now = new Date("2026-12-26");
    expect(staleAuditDate(new Date("2026-11-20"), now)).toBe("20 November 2026");
    expect(staleAuditDate(new Date("2026-12-10"), now)).toBeNull();
  });

  it("does not cut a task title at the dot in a file name", () => {
    const [task] = findingsToTasks([
      { type: "wp_xmlrpc_exposed", severity: "medium", url: "/", message: "[WordPress] xmlrpc.php is exposed. Rarely needed." },
    ]);
    expect(task.title).toBe("[WordPress] xmlrpc.php is exposed");
  });
});
