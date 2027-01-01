import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { checkPage, runAudit } from "./audit";

function canonicalFindings(path: string, href: string) {
  const url = `https://example.org${path}`;
  return checkPage({
    url, finalUrl: url, status: 200, headers: new Headers(), responseTimeMs: 10, redirectHops: 0,
    html: `<link href="${href}" rel=" alternate CANONICAL ">`,
  }).findings.map((f) => f.type).filter((type) => type.includes("canonical"));
}

it("accepts the same path with a trailing slash or dropped presentation parameters", () => {
  const page = "/gift?id=Ab&design=Black+Edition";
  expect(canonicalFindings(page, "https://EXAMPLE.org/gift/?id=Ab&amp;design=Black+Edition")).toEqual([]);
  expect(canonicalFindings(page, "/gift/?id=Ab")).toEqual([]);
  expect(canonicalFindings(page, "/gift")).toEqual([]);
});

it("flags changes to path case, origin and retained query values", () => {
  const page = "/gift?id=Ab&design=Black+Edition";
  for (const href of ["/Gift", "https://other.org/gift", "/gift?id=ab&design=Black+Edition", "/gift?id=ab", "/gift?id=2", "/gift?new=Ab"]) {
    expect(canonicalFindings(page, href)).toEqual(["non_self_canonical"]);
  }
  expect(canonicalFindings(page, "http://")).toEqual(["invalid_canonical"]);
});

it("keeps all values of a repeated key in order", () => {
  const page = "/gift?id=A&id=B&design=blue";
  expect(canonicalFindings(page, "?id=A&id=B")).toEqual([]);
  expect(canonicalFindings(page, "?id=A")).toEqual(["non_self_canonical"]);
  expect(canonicalFindings(page, "?id=B&id=A")).toEqual(["non_self_canonical"]);
});

it("excludes a case-changing canonical from duplicate titles without treating a slash as another hop", async () => {
  const server = createServer((req, res) => {
    if (req.url !== "/Gift" && req.url !== "/gift") return res.writeHead(404).end();
    const href = req.url === "/Gift" ? "/gift" : "/gift/";
    res.setHeader("content-type", "text/html");
    res.end(`<title>Gift certificate</title><link rel="canonical" href="${href}"><a href="/gift">Gift</a>`);
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const audit = await runAudit(`${base}/Gift`, { maxDepth: 1, allowPrivateHosts: true, renderJs: false });
    expect(audit.pagesCrawled).toBe(2);
    const types = audit.findings.map((f) => f.type);
    expect(types).toContain("non_self_canonical");
    expect(types).not.toContain("duplicate_title");
    expect(types).not.toContain("canonical_chain");
  } finally {
    await once(server.close(), "close");
  }
});
