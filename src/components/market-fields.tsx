"use client";

import { CountrySelect, SELECT_CLASS } from "@/components/country-select";
import { languageForCountry } from "@/lib/countries";
import { LANGUAGES } from "@/lib/languages";

export type Market = { country: string; language: string };

/**
 * The country and language a client is tracked in.
 *
 * Shared by the add form, the edit form and the onboarding wizard. Picking
 * a country also picks its language, which can still be changed after.
 */
export function MarketFields({
  value,
  onChange,
  saved,
  measured = 0,
}: {
  value: Market;
  onChange: (market: Market) => void;
  /**
   * What the client has now. Without it the client is being added, and
   * both fields offer to detect the answer from the website.
   */
  saved?: Market;
  /** How many of its keywords have positions measured in that market. */
  measured?: number;
}) {
  const detect = !saved;
  const changed =
    !detect &&
    (saved.country !== value.country || saved.language !== value.language);

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <label className="block space-y-1 text-xs">
        <span className="text-muted-foreground">Country</span>
        <CountrySelect
          value={value.country}
          emptyLabel={detect ? "Detect from the website" : undefined}
          onChange={(country) =>
            onChange({ country, language: country ? languageForCountry(country) : "" })
          }
        />
      </label>
      <label className="block space-y-1 text-xs">
        <span className="text-muted-foreground">Language</span>
        <select
          name="language"
          value={value.language}
          onChange={(e) => onChange({ ...value, language: e.target.value })}
          className={SELECT_CLASS}
        >
          {detect && <option value="">Detect from the website</option>}
          {value.language && !LANGUAGES.some((l) => l.code === value.language) && (
            <option value={value.language}>{value.language}</option>
          )}
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      {changed && measured > 0 && (
        <label className="block space-y-1 text-xs md:col-span-2">
          <span className="text-muted-foreground">
            {measured === 1
              ? "1 keyword already has positions measured in the old country or language."
              : `${measured} keywords already have positions measured in the old country or language.`}
          </span>
          <select name="moveMeasured" required defaultValue="" className={SELECT_CLASS}>
            <option value="" disabled>
              Choose what happens to them…
            </option>
            <option value="yes">Move them too, and delete their old positions</option>
            <option value="no">Leave them in the old country and language</option>
          </select>
        </label>
      )}
    </div>
  );
}
