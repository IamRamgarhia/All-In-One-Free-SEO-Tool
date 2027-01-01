/**
 * Text helpers shared by the PDF documents.
 *
 * The built-in PDF fonts can only print WinAnsi characters. Anything else
 * comes out as other characters with no error: "→" printed as "!'" and "▲"
 * as "%²", in reports sent to clients. Names did too: "Asociația" came out
 * as "Asocia!¶–". Symbols are replaced below. Text that still holds other
 * letters is drawn with Liberation Sans, which has the same widths as
 * Helvetica and covers Latin, Greek and Cyrillic.
 */

import { existsSync } from "node:fs";
import path from "node:path";

const FONT_FILES: Record<string, string> = {
  Helvetica: "LiberationSans-Regular.ttf",
  "Helvetica-Bold": "LiberationSans-Bold.ttf",
  "Helvetica-Oblique": "LiberationSans-Italic.ttf",
};

const PRINTABLE: Record<string, string> = {
  "→": "to", "←": "from", "▲": "Up", "▼": "Down", "↑": "Up", "↓": "Down",
  "✓": "•", "✔": "•", "●": "•", "○": "•", "★": "*", "−": "-", "‑": "-",
  "≤": "<=", "≥": ">=", "≈": "~", "₹": "Rs ", "\u202f": " ", "\u2009": " ",
  "\u200b": "", "\ufeff": "",
};

export function pdfText(s: string): string {
  return s.replace(/[→←▲▼↑↓✓✔●○★−‑≤≥≈₹\u202f\u2009\u200b\ufeff]/g, (c) => PRINTABLE[c] ?? c);
}

/**
 * The characters the built-in PDF fonts cannot print.
 *
 * WinAnsi covers Latin-1 plus a handful of typographic extras. Anything
 * outside it is silently written as its raw code units and renders as
 * mojibake — which is exactly how "○" became "%Ë" on thirty lines.
 * Exported so the test can assert no generated string contains one.
 */
export function unencodableCharacters(s: string): string[] {
  const EXTRA = new Set([
    "€", "‚", "ƒ", "„", "…", "†", "‡", "ˆ", "‰", "Š", "‹", "Œ", "Ž",
    "‘", "’", "“", "”", "•", "–", "—", "˜", "™", "š", "›", "œ", "ž", "Ÿ",
  ]);
  const bad: string[] = [];
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (code <= 0xff) continue;
    if (EXTRA.has(ch)) continue;
    if (!bad.includes(ch)) bad.push(ch);
  }
  return bad;
}

/** Make every `.text()` call on this document printable. Call it first. */
export function makeTextPrintable(doc: PDFKit.PDFDocument): void {
  const select = doc.font.bind(doc) as (...args: unknown[]) => PDFKit.PDFDocument;
  let current: unknown = "Helvetica";
  doc.font = ((name: unknown, ...rest: unknown[]) => {
    current = name;
    return select(name, ...rest);
  }) as typeof doc.font;

  // Measuring has to use the same letters as drawing. `text` measures each
  // word itself, and that must not switch the font back halfway.
  let switched = false;
  for (const method of ["text", "widthOfString", "heightOfString"] as const) {
    const run = doc[method].bind(doc) as (...args: unknown[]) => unknown;
    const printable = (text: unknown, ...rest: unknown[]) => {
      if (typeof text !== "string" || switched) return run(text, ...rest);
      const clean = pdfText(text);
      const file =
        unencodableCharacters(clean).length > 0 ? fontFile(doc) : null;
      if (!file) return run(clean, ...rest);
      switched = true;
      select(file);
      const result = run(clean, ...(method === "text" ? onHelveticaLine(doc, rest) : rest));
      select(current);
      switched = false;
      return result;
    };
    Object.assign(doc, { [method]: printable });
  }
}

/**
 * PDFKit places a line by the font's ascender, and Liberation Sans has a
 * taller one: its text sat lower than the Helvetica beside it.
 */
function onHelveticaLine(doc: PDFKit.PDFDocument, args: unknown[]): unknown[] {
  const HELVETICA_ASCENDER = 0.718;
  const { _fontSize: size } = doc as unknown as { _fontSize: number };
  const last = args.at(-1);
  const given = typeof last === "object" && last !== null ? last : null;
  const position = given ? args.slice(0, -1) : args;
  const options = { baseline: -HELVETICA_ASCENDER * size, ...given };
  return position.length === 0 ? [options] : [position[0], position[1], options];
}

/**
 * Our file for the built-in font in use, or null when there is none to use.
 * Goes by the font itself: another one can be registered under its name
 * (see report-fonts.ts), and that one has its own letters.
 */
function fontFile(doc: PDFKit.PDFDocument): string | null {
  const { name } = (doc as unknown as { _font: { name: string } })._font;
  if (!(name in FONT_FILES)) return null;
  const file = path.join(process.cwd(), "src", "lib", "fonts", FONT_FILES[name]);
  return existsSync(file) ? file : null;
}

/**
 * Draw a line in the bottom margin. PDFKit starts a new page for text below
 * the margin, which left every report ending on a page with only its footer.
 */
export function drawInBottomMargin(doc: PDFKit.PDFDocument, draw: () => void): void {
  const bottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  draw();
  doc.page.margins.bottom = bottom;
}

export type MarkdownLine = {
  kind: "heading" | "bullet" | "text";
  runs: { text: string; bold: boolean }[];
};

/** The little Markdown a model writes: headings, bullets and bold. */
export function parseMarkdown(md: string): MarkdownLine[] {
  return md.split(/\r?\n/).flatMap((raw): MarkdownLine[] => {
    const line = raw.trim();
    if (!line || /^([-*_])\1{2,}$/.test(line)) return [];
    const heading = line.match(/^#{1,6}\s+(.*?)\s*#*$/);
    if (heading) {
      return [{ kind: "heading", runs: [{ text: heading[1].replace(/\*\*/g, ""), bold: true }] }];
    }
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    const runs = (bullet ? bullet[1] : line)
      .split(/(\*\*[^*]+\*\*)/)
      .filter(Boolean)
      .map((part) =>
        /^\*\*[^*]+\*\*$/.test(part)
          ? { text: part.slice(2, -2), bold: true }
          : { text: part.replace(/\*\*|`/g, ""), bold: false },
      );
    return [{ kind: bullet ? "bullet" : "text", runs }];
  });
}
