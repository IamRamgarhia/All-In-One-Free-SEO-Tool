import { describe, expect, it } from "vitest";
import PDFDocument from "pdfkit";
import { drawInBottomMargin, parseMarkdown, pdfText } from "./pdf-text";
import { unencodableCharacters } from "./plan-pdf";

describe("text in PDFs", () => {
  it("replaces what the built-in fonts print as rubbish", () => {
    const out = pdfText("100 → 83 ▲ ▼ ✓ − ≥ ₹500");
    expect(unencodableCharacters(out)).toEqual([]);
    expect(out).toContain("100 to 83");
  });

  it("turns the model's Markdown into lines to draw, with no marks left", () => {
    const lines = parseMarkdown("## What worked\n\n* **Speed:** up 5\n1. Next\nPlain **bold** end\n---");
    expect(lines.map((l) => l.kind)).toEqual(["heading", "bullet", "bullet", "text"]);
    expect(lines[1].runs).toEqual([
      { text: "Speed:", bold: true },
      { text: " up 5", bold: false },
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/[#*]/);
  });

  it("draws a footer without starting a page for it", () => {
    const doc = new PDFDocument({ size: "A4", margin: 60, bufferPages: true });
    drawInBottomMargin(doc, () => doc.text("footer", 56, doc.page.height - 40));
    expect(doc.bufferedPageRange().count).toBe(1);
    expect(doc.page.margins.bottom).toBe(60);
    doc.end();
  });
});
