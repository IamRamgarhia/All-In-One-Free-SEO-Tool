/**
 * Text helpers shared by the PDF documents.
 *
 * The built-in PDF fonts can only print WinAnsi characters. Anything else
 * comes out as other characters with no error: "→" printed as "!'" and "▲"
 * as "%²", in reports sent to clients.
 */

const PRINTABLE: Record<string, string> = {
  "→": "to", "←": "from", "▲": "Up", "▼": "Down", "↑": "Up", "↓": "Down",
  "✓": "•", "✔": "•", "●": "•", "○": "•", "★": "*", "−": "-", "‑": "-",
  "≤": "<=", "≥": ">=", "≈": "~", "₹": "Rs ", "\u202f": " ", "\u2009": " ",
  "\u200b": "", "\ufeff": "",
};

export function pdfText(s: string): string {
  return s.replace(/[→←▲▼↑↓✓✔●○★−‑≤≥≈₹\u202f\u2009\u200b\ufeff]/g, (c) => PRINTABLE[c] ?? c);
}

/** Make every `.text()` call on this document printable. */
export function makeTextPrintable(doc: PDFKit.PDFDocument): void {
  const draw = doc.text.bind(doc) as (...args: unknown[]) => PDFKit.PDFDocument;
  doc.text = ((text: unknown, ...rest: unknown[]) =>
    draw(typeof text === "string" ? pdfText(text) : text, ...rest)) as typeof doc.text;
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
