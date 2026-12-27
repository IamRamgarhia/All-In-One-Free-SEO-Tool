import { ExternalLink } from "lucide-react";
import { getPageSpeedKey } from "@/lib/pagespeed";
import { getSetting } from "@/lib/settings-store";
import { clearSpeedKey, saveSpeedKey } from "./speed-key-actions";

/**
 * The free Google API key for PageSpeed and real-user speed data.
 *
 * Every speed tool read this setting and the setup steps said where to
 * paste it, but no page ever had the field.
 */
export async function SpeedKeyForm() {
  const [active, saved] = await Promise.all([
    getPageSpeedKey(),
    getSetting<string>("api.pagespeed"),
  ]);
  return (
    <section
      id="speed-key"
      className="glass-apple scroll-mt-20 space-y-3 rounded-2xl p-5"
    >
      <div>
        <h2 className="text-base font-semibold">Free Google key for speed data</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Turns on real-user speed data and gives your speed checks their own
          daily allowance of 25,000. No sign-in needed. In Google Cloud, enable
          the PageSpeed Insights API and the Chrome UX Report API for the same
          project.{" "}
          <a
            href="https://developers.google.com/speed/docs/insights/v5/get-started"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-primary underline underline-offset-2"
          >
            Get a key
            <ExternalLink className="size-3" />
          </a>
        </p>
      </div>
      {active ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-medium">Key saved.</span>
          {saved ? (
            <form action={clearSpeedKey}>
              <button
                type="submit"
                className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Remove it
              </button>
            </form>
          ) : (
            <span className="text-muted-foreground">
              It comes from PAGESPEED_API_KEY on this server.
            </span>
          )}
        </div>
      ) : (
        <form action={saveSpeedKey} className="flex flex-wrap gap-2">
          <input
            name="key"
            type="password"
            required
            autoComplete="off"
            aria-label="Google API key"
            placeholder="Paste the key"
            className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
          <button
            type="submit"
            className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            Save key
          </button>
        </form>
      )}
    </section>
  );
}
