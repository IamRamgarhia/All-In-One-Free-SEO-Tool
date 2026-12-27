import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The app is teal, black and white, with red for things that are wrong.
 * That holds because globals.css redefines the hue names; these fail if a
 * hue escapes it, or if a text colour drops below readable contrast.
 */
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
const theme = css.slice(css.indexOf("@theme {"), css.indexOf("}", css.indexOf("@theme {")));

type Lch = [number, number, number];
const parse = (v: string): Lch => v.trim().split(/\s+/).map(Number) as Lch;
const ramp = (name: string, step: number) =>
  parse(theme.match(new RegExp(`--color-${name}-${step}: oklch\\(([^)]+)\\)`))![1]);
const token = (block: string, name: string) =>
  parse(block.match(new RegExp(`--${name}: oklch\\(([^)/]+)\\)`))![1]);

/** Relative luminance, via OKLab to linear sRGB. */
function luminance([L, C, H]: Lch): number {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const r = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}
const contrast = (x: Lch, y: Lch) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};

const light = css.slice(css.indexOf("\n:root {"), css.indexOf("\n.dark {"));
const dark = css.slice(css.indexOf("\n.dark {"), css.indexOf("@layer base"));

describe("palette", () => {
  it("knows black on white is 21:1", () => {
    expect(contrast([0, 0, 0], [1, 0, 0])).toBeCloseTo(21, 0);
  });

  it("turns every hue name into teal, grey or red", () => {
    for (const n of ["violet", "purple", "fuchsia", "pink", "indigo", "blue", "sky", "cyan", "emerald", "green", "lime"])
      expect(ramp(n, 500), n).toEqual(ramp("teal", 500));
    for (const n of ["amber", "orange", "yellow", "zinc", "slate"]) expect(ramp(n, 500)[1], n).toBe(0);
    expect(ramp("rose", 500)).toEqual(ramp("red", 500));
  });

  it.each([["light", light], ["dark", dark]])("%s text is readable (4.5:1)", (_n, block) => {
    const bg = token(block, "background");
    const card = token(block, "card");
    for (const t of ["foreground", "muted-foreground", "primary", "destructive"]) {
      expect(contrast(token(block, t), bg), `${t} on background`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(block, t), card), `${t} on card`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(token(block, "primary-foreground"), token(block, "primary"))).toBeGreaterThanOrEqual(4.5);
  });

  it("light mode's remapped label shades are readable on white", () => {
    // -200/-300 become -700 and -400 becomes -600 there.
    for (const n of ["teal", "red", "amber"]) {
      expect(contrast(ramp(n, 700), [1, 0, 0]), `${n}-700`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
