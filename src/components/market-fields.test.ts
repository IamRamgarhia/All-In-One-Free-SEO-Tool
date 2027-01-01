import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { COUNTRIES, languageForCountry } from "@/lib/countries";
import { LANGUAGES } from "@/lib/languages";
import { MarketFields } from "./market-fields";

const render = (props: Partial<Parameters<typeof MarketFields>[0]>) =>
  renderToStaticMarkup(
    createElement(MarketFields, {
      value: { country: "RO", language: "ro" },
      onChange: () => {},
      ...props,
    }),
  );

it("offers the language of every country it offers", () => {
  // The onboarding wizard had twelve languages and no Romanian, so a client
  // in Romania was saved as English whatever the user did.
  const offered = new Set(LANGUAGES.map((l) => l.code));
  const missing = COUNTRIES.map((c) => languageForCountry(c.code)).filter((l) => !offered.has(l));
  expect(missing).toEqual([]);
  expect(render({})).toContain('<option value="ro" selected="">Romanian</option>');
});

it("keeps a saved language that is not on the list", () => {
  // A select without the saved value shows its first option and saves that.
  expect(render({ value: { country: "GB", language: "en-GB" } }))
    .toContain('<option value="en-GB" selected="">en-GB</option>');
});

it("offers detection only for a client that is being added", () => {
  const saved = { country: "RO", language: "ro" };
  expect(render({ saved })).not.toContain("Detect from the website");
  expect(render({ value: { country: "", language: "" } }))
    .toContain('<option value="" selected="">Detect from the website</option>');
});

it("asks about measured keywords only once the market has changed", () => {
  const saved = { country: "US", language: "en" };
  expect(render({ saved, measured: 3 })).toContain('name="moveMeasured"');
  expect(render({ saved, measured: 0 })).not.toContain('name="moveMeasured"');
  expect(render({ saved, measured: 3, value: saved })).not.toContain('name="moveMeasured"');
});
