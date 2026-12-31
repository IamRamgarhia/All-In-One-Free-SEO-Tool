import { expect, it } from "vitest";
import { documentLanguage, keywordMarket, siteMarket } from "./site-market";

it("uses local domains when no homepage metadata is available", () => {
  for (const url of ["https://example.ru/", "example.xn--p1ai", "example.su"]) {
    expect(siteMarket(url)).toEqual({ country: "RU", language: "ru" });
  }
  expect(siteMarket("shop.example.co.uk")).toEqual({ country: "GB", language: "en" });
});

it("reads the document language, not data attributes or nested tags", () => {
  const lang = documentLanguage(`<html data-lang="en" title="x > y" lang='fr-CA'>`);
  expect(siteMarket("example.com", lang)).toEqual({ country: "CA", language: "fr" });
  expect(siteMarket("example.de", lang)).toEqual({ country: "DE", language: "fr" });
  expect(documentLanguage(`<html><div lang="de">`)).toBeUndefined();
  expect(documentLanguage(`<HTML LANG=pt_BR>`)).toBe("pt_BR");
});

it("falls back to locale on global domains and tolerates unusable inputs", () => {
  expect(siteMarket("example.io", "pt_BR")).toEqual({ country: "BR", language: "pt" });
  expect(siteMarket("example.ai", "ja")).toEqual({ country: "JP", language: "ja" });
  expect(siteMarket("not a URL", "!invalid")).toEqual({ country: "US", language: "en" });
});

it("preserves explicit client targets independently of detected defaults", () => {
  expect(siteMarket("example.de", "de", { country: "ca", language: "fr" }))
    .toEqual({ country: "CA", language: "fr" });
  expect(siteMarket("example.de", "en", { country: "uk", language: " " }))
    .toEqual({ country: "GB", language: "en" });
});

it("inherits the client language unless a different keyword market is chosen", () => {
  const client = { country: "CA", language: "fr" };
  expect(keywordMarket(client)).toEqual(client);
  expect(keywordMarket(client, { country: " ", language: "" })).toEqual(client);
  expect(keywordMarket(client, { country: "ca" })).toEqual(client);
  expect(keywordMarket(client, { country: "de" })).toEqual({ country: "DE", language: "de" });
  expect(keywordMarket(client, { country: "de", language: "en" }))
    .toEqual({ country: "DE", language: "en" });
});
