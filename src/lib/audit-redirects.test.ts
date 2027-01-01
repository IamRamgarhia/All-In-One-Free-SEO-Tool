import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { runAudit } from "./audit";

/** Two addresses that land on one page are one page, however it is reached. */
it.each([
  ["the same HTML every time", "/target", 2],
  ["a token that changes on every visit", "/target", 2],
  ["several redirects and no direct link", "/alias", 2],
  ["a redirected homepage", "/target", 1],
] as const)("counts a redirect target once with %s", async (scenario, other, expected) => {
  let visits = 0;
  const server = createServer((req, res) => {
    const path = req.url;
    if (path === "/old" || path === "/alias" ||
        (path === "/" && scenario === "a redirected homepage")) {
      res.writeHead(302, { location: "/target" }).end();
      return;
    }
    if (path !== "/" && path !== "/target") {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("content-type", "text/html");
    if (path === "/") {
      res.end(`<a href="/old">Old</a><a href="${other}">Other</a>`);
      return;
    }
    visits++;
    const token = scenario.startsWith("a token") ? `<meta name="csrf" content="${visits}">` : "";
    res.end(`${token}<a href="/old">Old</a><a href="/target">Target</a>`);
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const result = await runAudit(base, { maxDepth: 1, allowPrivateHosts: true, renderJs: false });
    expect(result.pagesCrawled).toBe(expected);
    if (scenario === "a redirected homepage") expect(result.finalUrl).toBe(`${base}/target`);
  } finally {
    await once(server.close(), "close");
  }
}, 30_000);

it("reads an address listed twice in the sitemap once", async () => {
  let visits = 0;
  const server = createServer((req, res) => {
    const base = `http://${req.headers.host}`;
    if (req.url === "/sitemap.xml") {
      res.setHeader("content-type", "application/xml");
      res.end(`<?xml version="1.0"?><urlset>${`<url><loc>${base}/page</loc></url>`.repeat(3)}</urlset>`);
      return;
    }
    if (req.url !== "/" && req.url !== "/page") {
      res.writeHead(404).end();
      return;
    }
    if (req.url === "/page") visits++;
    res.setHeader("content-type", "text/html");
    res.end("<p>Page</p>");
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const result = await runAudit(base, { maxDepth: 1, allowPrivateHosts: true, renderJs: false });
    expect(result.pagesCrawled).toBe(2);
    expect(visits).toBe(1);
  } finally {
    await once(server.close(), "close");
  }
}, 30_000);
