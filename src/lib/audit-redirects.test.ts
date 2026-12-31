import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { runAudit } from "./audit";

it.each([
  ["matching responses", 2],
  ["different HTML", 3],
  ["different robots headers", 3],
  ["a non-200 response", 3],
  ["two redirects without a direct visit", 3],
  ["a redirected homepage", 2],
] as const)("counts documents with %s", async (scenario, expected) => {
  let visits = 0;
  const server = createServer((req, res) => {
    const path = req.url;
    if (path === "/old" || path === "/alias" ||
        (path === "/" && scenario === "a redirected homepage")) {
      res.writeHead(302, { location: "/target" }).end();
      return;
    }
    res.setHeader("content-type", "text/html");
    if (path === "/") {
      const other = scenario === "two redirects without a direct visit" ? "/alias" : "/target";
      res.end(`<a href="/old">Old</a><a href="${other}">Other</a>`);
      return;
    }
    if (path !== "/target") {
      res.writeHead(404).end();
      return;
    }
    if (++visits === 2) {
      if (scenario === "different robots headers") res.setHeader("x-robots-tag", "noindex");
      if (scenario === "a non-200 response") res.statusCode = 203;
      if (scenario === "different HTML") {
        res.end('<meta name="robots" content="noindex">');
        return;
      }
    }
    res.end('<a href="/target">Target</a>');
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const result = await runAudit(base, { maxDepth: 1, allowPrivateHosts: true, renderJs: false });
    expect(result.pagesCrawled).toBe(expected);
    const types = result.findings.map((finding) => finding.type);
    if (scenario === "different robots headers") expect(types).toContain("xrobots_noindex");
    if (scenario === "different HTML") expect(types).toContain("noindex_set");
    if (scenario === "a redirected homepage") expect(result.finalUrl).toBe(`${base}/target`);
  } finally {
    await once(server.close(), "close");
  }
}, 30_000);
