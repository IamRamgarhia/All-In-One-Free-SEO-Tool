"use server";

import { createWorker } from "tesseract.js";
import { callAI } from "@/lib/ai-call";
import { guardAction } from "@/lib/action-guard";

export type OcrResult =
  | {
      ok: true;
      text: string;
      structured: ExtractedFields;
      provider: string;
    }
  | { ok: false; error: string };

export type ExtractedFields = {
  metrics: { label: string; value: string; previous?: string }[];
  queries: { query: string; position?: string; clicks?: string }[];
  date?: string;
  source?: string;
  notes?: string;
};

export async function extractScreenshotText(
  _prev: OcrResult | null,
  formData: FormData,
): Promise<OcrResult> {
  await guardAction("edit", formData.get("clientId"));
  const dataUrl = String(formData.get("imageDataUrl") ?? "");
  if (!dataUrl.startsWith("data:image/")) {
    return { ok: false, error: "No image provided." };
  }

  const m = dataUrl.match(/^data:(image\/[a-zA-Z+]+);base64,(.+)$/);
  if (!m) {
    return { ok: false, error: "Invalid image data." };
  }
  const buffer = Buffer.from(m[2], "base64");
  if (buffer.length > 8 * 1024 * 1024) {
    return { ok: false, error: "Image too large (>8 MB)." };
  }

  let text = "";
  try {
    const worker = await createWorker("eng");
    const { data } = await worker.recognize(buffer);
    text = data.text.trim();
    await worker.terminate();
  } catch (err) {
    return {
      ok: false,
      error: `OCR failed: ${(err as Error).message}`,
    };
  }

  if (!text) {
    return {
      ok: false,
      error:
        "Couldn't read any text from this image. Try a higher-resolution screenshot.",
    };
  }

  // Try to enrich with LLM structured extraction; fall back to heuristic
  const llm = await tryLlmExtraction(text);
  const structured = llm ?? heuristicExtract(text);
  const provider = llm ? "AI extraction" : "Heuristic parser";

  return { ok: true, text, structured, provider };
}

async function tryLlmExtraction(text: string): Promise<ExtractedFields | null> {
  const prompt = `You are extracting SEO data from text that was OCR'd from a screenshot.
The user pasted a screenshot from an SEO dashboard (GSC, GA4, Ahrefs, Semrush, etc.).

Return a strict JSON object with this shape:
{
  "metrics": [ { "label": "...", "value": "...", "previous": "..." (optional) } ],
  "queries": [ { "query": "...", "position": "..." (optional), "clicks": "..." (optional) } ],
  "date": "YYYY-MM-DD or period text" (optional),
  "source": "GSC | GA4 | Ahrefs | Semrush | Other" (optional),
  "notes": "any caveats or things you couldn't parse"
}

Only include items you can identify confidently. Empty arrays are fine.

Raw OCR text:
"""
${text.slice(0, 8000)}
"""

Reply with just the JSON object, no preamble.`;

  try {
    const raw = await callAI({
      system: "You extract structured data and reply with JSON only.",
      user: prompt,
      maxTokens: 1500,
      temperature: 0.1,
      timeoutMs: 25_000,
      ignoreCreditSaver: true,
    });

    if (!raw) return null;
    // Strip code fences if Claude added them
    const json = raw
      .replace(/^```(?:json)?/m, "")
      .replace(/```\s*$/m, "")
      .trim();
    const parsed = JSON.parse(json) as ExtractedFields;
    return parsed;
  } catch {
    return null;
  }
}

function heuristicExtract(text: string): ExtractedFields {
  // Pull "Label: Value" pairs and try to detect metric blocks
  const metrics: ExtractedFields["metrics"] = [];
  const lines = text.split(/[\n\r]+/).map((l) => l.trim()).filter(Boolean);

  // Pattern: "Label: 1,234" or "Label 1,234"
  for (const line of lines) {
    const m = line.match(/^([A-Za-z][A-Za-z\s]+?)[:\s]+([\d,.%]+)$/);
    if (m && m[1].length < 50) {
      metrics.push({ label: m[1].trim(), value: m[2].trim() });
    }
  }

  // Crude date detection
  const dateMatch = text.match(/\b(\d{1,2}\s+\w+\s+\d{4})\b|\b(\d{4}-\d{2}-\d{2})\b/);

  return {
    metrics: metrics.slice(0, 20),
    queries: [],
    date: dateMatch?.[0],
    notes: metrics.length === 0
      ? "No obvious key:value pairs found. Try connecting an API key for smarter extraction."
      : undefined,
  };
}
