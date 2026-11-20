/**
 * Editing a client must not fail on a field the user cannot see.
 *
 * WHY THIS TEST EXISTS — issue #61, reported as "the Google Business
 * profile field is not saved". It was not that field. Every save of
 * every client without a GitHub repo failed, and had done for months.
 *
 * `optionalString` was `z.string().trim().max(500).optional().or(
 * z.literal("").transform(() => undefined))`. A zod union tries its
 * left side first, and the left side accepts `""` — so the
 * empty-string branch was dead code and `""` came through. `githubRepo`
 * then refined on `v === undefined || normalizeGithubRepo(v) !== null`,
 * and the GitHub box is a HIDDEN input on the edit form, always
 * submitted, empty for anyone who has not picked a repo. So the form
 * rejected itself over a value the user could neither see nor change.
 *
 * Nothing threw. The action returned
 * `{"ok":false,"errors":{"githubRepo":"…"}}`, and the form rendered
 * errors for `url` and `name` only, so the screen said nothing at all.
 * "Prefer bugs that crash over bugs that lie": this one lied by staying
 * quiet, which is worse again.
 *
 * Measured on the real build before and after — before: `gbp_url` and
 * `phone` unchanged in the database, no message on screen. After: both
 * written, and an invalid repo produces a visible "Nothing was saved.
 * GitHub repository: Use owner/name or a github.com link."
 */

import { describe, expect, it } from "vitest";
import {
  CLIENT_FORM_FIELDS,
  clientInput,
  optionalString,
  updateClientInput,
} from "./client-form-schema";

/** Exactly what the edit form submits for a client with nothing optional set. */
function editPayload(over: Record<string, unknown> = {}) {
  return {
    id: "39",
    name: "Prateek Tapes",
    url: "https://prateektapes.com/",
    niche: "",
    description: "",
    logoUrl: "",
    address: "",
    phone: "",
    email: "",
    gbpUrl: "",
    localPath: "",
    githubRepo: "",
    baseBranch: "main",
    prMode: "off",
    facebook: "",
    twitter: "",
    instagram: "",
    linkedin: "",
    youtube: "",
    tiktok: "",
    ...over,
  };
}

describe("optionalString", () => {
  it("turns an empty box into 'not set', not into an empty string", () => {
    // The whole bug, in one assertion. `""` here is what broke #61.
    expect(optionalString.parse("")).toBeUndefined();
    expect(optionalString.parse("   ")).toBeUndefined();
    expect(optionalString.parse(undefined)).toBeUndefined();
  });

  it("still keeps and trims a real value", () => {
    expect(optionalString.parse("  hello  ")).toBe("hello");
  });

  it("still rejects something far too long", () => {
    // The length cap is the reason this schema exists at all; losing it
    // while fixing the empty case would be a silent trade.
    expect(optionalString.safeParse("x".repeat(501)).success).toBe(false);
    expect(optionalString.safeParse("x".repeat(500)).success).toBe(true);
  });
});

describe("editing a client", () => {
  it("accepts a client with no GitHub repo", () => {
    const parsed = updateClientInput.safeParse(editPayload());
    expect(
      parsed.success
        ? null
        : parsed.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`),
      "an edit with every optional field empty must be valid",
    ).toBeNull();
  });

  it("saves the Google Business profile the reporter could not save", () => {
    const parsed = updateClientInput.safeParse(
      editPayload({ gbpUrl: "https://maps.app.goo.gl/AbCdEf123" }),
    );
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.gbpUrl).toBe("https://maps.app.goo.gl/AbCdEf123");
    }
  });

  it.each([
    ["a Maps share link", "https://maps.app.goo.gl/AbCdEf123"],
    ["a cid link", "https://maps.google.com/?cid=12345678901234567890"],
    ["a plain business name", "Lalit Jain Industries"],
    [
      "a long place URL",
      "https://www.google.com/maps/place/Some+Business/@28.6139391,77.2090212,17z/data=!4m8!3m7!1s0x390cfd5b347eb62d:0x52c2b7494e204dce!8m2!3d28.6139391!4d77.2090212",
    ],
  ])("accepts %s in the GBP field", (_label, value) => {
    // All four shapes the reporter tried. Every one of them was fine;
    // the field was never the problem, which is why guessing at the
    // field would have found nothing.
    const parsed = updateClientInput.safeParse(editPayload({ gbpUrl: value }));
    expect(parsed.success).toBe(true);
  });

  it("clears a field that has been emptied", () => {
    // `?? null` in the action turns undefined into a NULL write, so
    // emptying a box must mean "remove it" rather than "store an empty
    // string". The live database had `gbp_url = ''` and `address = ''`
    // rows from before this.
    const parsed = updateClientInput.safeParse(editPayload({ phone: "" }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.phone).toBeUndefined();
  });

  it("still refuses a repo that is not a repo", () => {
    // The rule was right; only its treatment of "empty" was wrong.
    const parsed = updateClientInput.safeParse(
      editPayload({ githubRepo: "this is not a repo at all" }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.path[0]).toBe("githubRepo");
    }
  });

  it("still requires a name and a usable URL", () => {
    expect(updateClientInput.safeParse(editPayload({ name: "" })).success).toBe(false);
    expect(updateClientInput.safeParse(editPayload({ url: "" })).success).toBe(false);
    // And still fixes up a bare domain rather than refusing it.
    const bare = updateClientInput.safeParse(editPayload({ url: "example.com" }));
    expect(bare.success && bare.data.url).toBe("https://example.com");
  });
});

describe("adding a client", () => {
  it("accepts the add form with only a URL and a name", () => {
    // The add form does not render the GitHub field at all, which is
    // why adding worked while editing did not — and why the report said
    // the problem was one field on one screen.
    const parsed = clientInput.safeParse({
      name: "New client",
      url: "example.com",
    });
    expect(parsed.success).toBe(true);
  });
});

describe("the form shows every error it can receive", () => {
  it("renders the error object, not a hand-picked pair of fields", () => {
    /**
     * The second half of #61. The action returned an error keyed by
     * field; the form read `errors.url` and `errors.name` and nothing
     * else, so seventeen of the nineteen possible failures were
     * invisible — including the one that was actually happening.
     *
     * Asserted as "iterates the object" rather than "mentions each
     * field", because a list of nineteen `errors.x &&` lines would pass
     * this test and break again on the twentieth field.
     */
    const form = readFormSource();
    expect(
      form,
      "the form no longer maps over the errors object, so a field with " +
        "no markup of its own can fail silently again",
    ).toMatch(/Object\.entries\(errors\)\.map/);
    expect(form, "no alert role on the summary").toMatch(/role="alert"/);
    // The summary must say that nothing was written. "Invalid" next to a
    // field reads as "fix this one"; the whole save was rejected.
    expect(form).toContain("Nothing was saved.");
  });

  it("has a human label for every field the schema can reject", () => {
    // A raw `gbpUrl` in front of someone who typed into a box labelled
    // "Google Business profile" is the same failure one step smaller.
    const form = readFormSource();
    const labels = form.slice(
      form.indexOf("const FIELD_LABELS"),
      form.indexOf("type GoogleStatus"),
    );
    const missing = CLIENT_FORM_FIELDS.filter((f) => !labels.includes(`${f}:`));
    expect(
      missing,
      `FIELD_LABELS has no entry for ${missing.join(", ")}, so those ` +
        `would be shown to the user under their code name`,
    ).toEqual([]);
  });
});

function readFormSource(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readFileSync } = require("node:fs") as typeof import("node:fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { join } = require("node:path") as typeof import("node:path");
  return readFileSync(
    join(process.cwd(), "src/app/clients/new/new-client-form.tsx"),
    "utf8",
  );
}
