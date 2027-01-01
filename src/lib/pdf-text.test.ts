import { describe, expect, it } from "vitest";
import PDFDocument from "pdfkit";
import {
  drawInBottomMargin,
  makeTextPrintable,
  parseMarkdown,
  pdfText,
  unencodableCharacters,
} from "./pdf-text";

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

  it.each(["Helvetica", "Helvetica-Bold", "Helvetica-Oblique"])(
    "prints names in other alphabets with %s",
    async (font) => {
      const doc = new PDFDocument({ compress: false });
      const chunks: Buffer[] = [];
      doc.on("data", (c: Buffer) => chunks.push(c));
      const done = new Promise((resolve) => doc.on("end", resolve));
      makeTextPrintable(doc);
      doc.font(font).text("Asociația Łódź Ελλάδα Київ");
      doc.end();
      await done;
      // The table that says which letter each glyph in the file stands for.
      const pdf = Buffer.concat(chunks).toString("latin1").toLowerCase();
      for (const ch of "țŁźΕάКї") {
        const code = ch.codePointAt(0)!.toString(16).padStart(4, "0");
        expect(pdf, ch).toContain(`<${code}>`);
      }
    },
  );

  /** Where each run of text starts, and the font it uses, from the page itself. */
  async function runs(draw: (doc: PDFKit.PDFDocument) => void) {
    const doc = new PDFDocument({ compress: false });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    const done = new Promise((resolve) => doc.on("end", resolve));
    makeTextPrintable(doc);
    draw(doc);
    doc.end();
    await done;
    const pdf = Buffer.concat(chunks).toString("latin1");
    return [...pdf.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm\n\/(F\d+)/g)].map((m) => ({
      y: Number(m[1]),
      font: m[2],
    }));
  }

  it("keeps other alphabets on the same line as the text beside them", async () => {
    const [a, b, c] = await runs((doc) => {
      doc.font("Helvetica").fontSize(20).text("Client: ", { continued: true });
      doc.text("Asociația", { continued: true }).text(" SRL");
    });
    expect(b.font).not.toBe(a.font);
    expect(c.font).toBe(a.font);
    expect(b.y).toBeCloseTo(a.y, 2);
    expect(c.y).toBeCloseTo(a.y, 2);

    const [d, e] = await runs((doc) => {
      doc.font("Helvetica").fontSize(20).text("Client", 72, 100);
      doc.text("Asociația", 200, 100, { width: 200 });
    });
    expect(e.y).toBeCloseTo(d.y, 2);
  });

  it("measures the letters it is going to draw", () => {
    const doc = new PDFDocument();
    makeTextPrintable(doc);
    doc.font("Helvetica").fontSize(20);
    // "ț" is as wide as "t", and both lines are as tall.
    expect(doc.widthOfString("țțț")).toBeCloseTo(doc.widthOfString("ttt"), 0);
    expect(doc.heightOfString("țțț")).toBeCloseTo(doc.heightOfString("ttt"), 0);
  });

  it("goes by the font in use when the user registers their own", async () => {
    const other = "src/lib/fonts/LiberationSans-Italic.ttf";
    const [bold, boldName] = await runs((doc) => {
      doc.registerFont("Helvetica-Bold", other);
      doc.font("Helvetica-Bold").text("Plain").text("Asociația");
    });
    expect(boldName.font).toBe(bold.font);

    // PDFKit loaded its own Helvetica before this, and keeps using it.
    const [plain, name] = await runs((doc) => {
      doc.registerFont("Helvetica", other);
      doc.font("Helvetica").text("Plain").text("Asociația");
    });
    expect(name.font).not.toBe(plain.font);
  });
});
