import { afterEach, expect, it, vi } from "vitest";
import { measureCwvPsi } from "./local-cwv-psi";
import { scanCwv } from "./pagespeed";

vi.mock("./settings-store", () => ({ getSetting: async () => null }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const url = "https://example.com/";
const lighthouseResult = {
  categories: { performance: { score: 0 }, accessibility: { score: 0 } },
  audits: {
    "largest-contentful-paint": { numericValue: 1200 },
    "cumulative-layout-shift": { numericValue: 0.03 },
    "total-blocking-time": { numericValue: 760 },
    "interaction-to-next-paint": { numericValue: 42 },
  },
};

it.each([
  "<html>unavailable</html>",
  "null",
  "{}",
  JSON.stringify({ lighthouseResult: { categories: { seo: { score: 1 } } } }),
  ...[null, "0", -1, 1.1].map((score) =>
    JSON.stringify({ lighthouseResult: { categories: { performance: { score } } } }),
  ),
  JSON.stringify({ lighthouseResult: { ...lighthouseResult, runtimeError: { code: "NO_FCP" } } }),
])("rejects an unusable PSI response in both clients: %s", async (body) => {
  vi.stubGlobal("fetch", async () => new Response(body));
  expect(await scanCwv({ url })).toMatchObject({ ok: false, performance: null, overall: null });
  expect(await measureCwvPsi(url)).toMatchObject({
    ok: false, performanceScore: null, failure: { retryLocally: true },
  });
});

it("classifies a quota error even on HTTP 200 with a score", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ lighthouseResult, error: { code: 429 } }));
  for (const result of [await scanCwv({ url }), await measureCwvPsi(url)]) {
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/quota/i);
  }
});

it("keeps zero scores and lab TBT without inventing field INP or a verdict", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ lighthouseResult }));
  expect(await scanCwv({ url })).toMatchObject({
    ok: true, performance: 0, accessibility: 0, seo: null, tbtMs: 760, inpMs: null, overall: null,
  });
  expect(await measureCwvPsi(url)).toMatchObject({
    ok: true, source: "psi", performanceScore: 0, tbtMs: 760,
  });
});

it.each([
  [2500, 200, 10, "pass"],
  [4000, 500, 25, "needs_improvement"],
  [4001, 0, 0, "fail"],
  [1200, 501, 0, "fail"],
  [1200, 100, 26, "fail"],
  [undefined, 350, 10, null],
] as const)("uses URL p75 LCP %s, INP %s and CLS %s for the verdict", async (lcp, inp, cls, overall) => {
  const metrics = {
    LARGEST_CONTENTFUL_PAINT_MS: { percentile: lcp },
    INTERACTION_TO_NEXT_PAINT: { percentile: inp },
    CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: cls },
  };
  vi.stubGlobal("fetch", async () => Response.json({ lighthouseResult, loadingExperience: { metrics } }));
  expect(await scanCwv({ url })).toMatchObject({
    lcpMs: 1200, cls: 3, tbtMs: 760, inpMs: inp, overall,
  });
});

it("ignores origin fallback but accepts URL INP in the alternate PSI key", async () => {
  const metrics = {
    LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2000 },
    INTERACTION_TO_NEXT_PAINT_MS: { percentile: 125 },
    CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 5 },
  };
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ lighthouseResult, loadingExperience: { metrics, origin_fallback: true } }))
    .mockResolvedValueOnce(Response.json({ lighthouseResult, loadingExperience: { metrics } })));
  expect(await scanCwv({ url })).toMatchObject({ inpMs: null, overall: null });
  expect(await scanCwv({ url })).toMatchObject({ inpMs: 125, overall: "pass" });
});
