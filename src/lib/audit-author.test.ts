import { expect, it } from "vitest";
import { checkPage } from "./audit";

function missing(nodes: unknown[], path = "/blog/post", extra = "") {
  const url = `https://example.org${path}`;
  const data = JSON.stringify({ "@graph": nodes });
  return checkPage({
    url, finalUrl: url, status: 200, redirectHops: 0, responseTimeMs: 15,
    headers: new Headers({ "content-type": "text/html" }),
    html: `${extra}<article>Text</article><script type="application/ld+json">${data}</script>`,
  }).findings.some((f) => f.type === "article_missing_author");
}

it.each(["Organization", "Person"])("accepts named %s authors inline and by reference", (type) => {
  const author = { "@type": type, name: "Editorial" };
  expect(missing([{ mainEntity: { "@type": "Article", author } }])).toBe(false);
  expect(missing([
    { "@type": "BlogPosting", author: [{ "@id": "#team" }] },
    { ...author, "@id": "#team" },
  ])).toBe(false);
});

it("requires a named author linked to the article", () => {
  const other = { "@type": "Person", name: "Other", "@id": "#other" };
  expect(missing([{ "@type": "NewsArticle" }, other])).toBe(true);
  expect(missing([{ "@type": "Article", author: { "@id": "#team" } }, other])).toBe(true);
  expect(missing([{ "@type": "Article", author: { "@type": "Organization", name: " " } }])).toBe(true);
});

it.each([
  "Jane Doe",
  ["Jane Doe", "Sam Roe"],
  { name: "Jane Doe" },
  { "@type": "NewsMediaOrganization", name: "Daily" },
])("accepts the other ways sites write an author: %j", (author) => {
  expect(missing([{ "@type": "BlogPosting", author }])).toBe(false);
});

it.each(["", " ", null, [], { "@type": "Person" }])("still reports an empty author: %j", (author) => {
  expect(missing([{ "@type": "BlogPosting", author }])).toBe(true);
});

it.each(["WebApplication", "ProfilePage", "AboutPage", "CollectionPage"])(
  "lets %s override the blog path but not an explicit article", (type) => {
    const page = { "@type": type };
    expect(missing([])).toBe(true);
    expect(missing([page])).toBe(false);
    expect(missing([page, { "@type": "Article" }])).toBe(true);
  },
);

it("preserves article subtypes, homepage and card exclusions, and HTML bylines", () => {
  expect(missing([{ "@type": "HowTo" }], "/recipe")).toBe(true);
  expect(missing([{ "@type": ["WebPage", "https://schema.org/TechArticle"] }], "/docs")).toBe(true);
  expect(missing([{ "@type": "Article" }], "/")).toBe(false);
  expect(missing([], "/shop")).toBe(false);
  expect(missing([], "/blog/post", '<span class="byline">Editor</span>')).toBe(false);
});
