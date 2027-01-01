export type CruxField =
  | { scope: "none" }
  | {
      scope: "url" | "origin";
      lcpMs: number | null;
      inpMs: number | null;
      /** PSI reports CLS in hundredths. */
      cls: number | null;
    };

export function fieldSummary(
  field: CruxField | null,
  overall: "pass" | "needs_improvement" | "fail" | null,
  legacyInpMs: number | null = null,
): string {
  if (!field) {
    const inp = legacyInpMs === null ? "" : `INP ${legacyInpMs}ms · `;
    return `${inp}This scan predates CrUX scope tracking. Rescan for a URL verdict.`;
  }
  if (field.scope === "none") {
    return "No CrUX coverage for this URL or its origin. Only lab results are available.";
  }

  const { lcpMs, inpMs, cls } = field;
  const values = [
    lcpMs !== null && `LCP ${lcpMs}ms`,
    inpMs !== null && `INP ${inpMs}ms`,
    cls !== null && `CLS ${(cls / 100).toFixed(2)}`,
  ].filter(Boolean).join(" · ");
  const missing = [lcpMs === null && "LCP", inpMs === null && "INP", cls === null && "CLS"]
    .filter(Boolean).join(" and ");
  const scope = field.scope === "origin" ? "Origin only" : "This URL";
  const verdict = field.scope === "url" && overall
    ? `URL verdict: ${overall.replace("_", " ")}`
    : "Not enough URL data for a verdict";
  return `CrUX p75 (${scope}): ${values}. ${missing ? `Missing ${missing}. ` : ""}${verdict}.`;
}
