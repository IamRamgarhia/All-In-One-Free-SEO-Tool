import { isCountryCode, languageForCountry, normaliseCountry } from "./countries";
import { attr } from "./html-text";

export function documentLanguage(head: string) {
  const tag = head.match(/<html(?=[\s>])(?:"[^"]*"|'[^']*'|[^'">])*>/i)?.[0];
  return tag ? attr(tag, "lang")?.trim() || undefined : undefined;
}

function siteCountry(url: string) {
  try {
    const host = new URL(url.includes("://") ? url : `https://${url}`).hostname;
    const suffix = host.replace(/\.$/, "").split(".").at(-1);
    if (suffix === "xn--p1ai" || suffix === "su") return "RU";
    // These country domains are widely used outside their home markets.
    if (!suffix || /^(ai|co|io|me|tv|cc|fm|ly|to|ws|eu)$/.test(suffix)) return;
    if (suffix === "uk" || isCountryCode(suffix)) return suffix;
  } catch { /* Leads may have no usable website. */ }
}

function parseLocale(lang?: string | null) {
  if (!lang) return;
  try {
    return new Intl.Locale(lang.trim().replaceAll("_", "-"));
  } catch { /* Ignore malformed language tags. */ }
}

type Market = { country?: string | null; language?: string | null };

export function siteMarket(url: string, lang?: string, explicit?: Market) {
  const locale = parseLocale(lang);
  const country = normaliseCountry(
    explicit?.country?.trim() || siteCountry(url) || locale?.region ||
      (locale?.language ? locale.maximize().region : undefined),
  );
  const language = parseLocale(explicit?.language)?.baseName || locale?.language || languageForCountry(country);
  return { country, language };
}

export function keywordMarket(client: Market, explicit?: Market) {
  const original = normaliseCountry(client.country);
  const country = explicit?.country?.trim() ? normaliseCountry(explicit.country) : original;
  const language = parseLocale(explicit?.language)?.baseName ||
    (country === original && client.language) || languageForCountry(country);
  return { country, language };
}
