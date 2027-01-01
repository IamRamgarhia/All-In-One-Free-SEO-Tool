import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { clientMetricSnapshots, clients } from "@/db/schema";

vi.mock("@/lib/google-updates-store", () => ({ getRankingUpdates: async () => [] }));

const { SnapshotSparklines } = await import("./snapshot-sparklines");

it("places each value at its own date", async () => {
  // Google's updates are drawn by date behind the line. The values were
  // spread evenly, so an update could sit over the wrong ones.
  const { id } = db.insert(clients).values({ name: "a", url: "https://a.example" }).returning().get();
  const health = [null, 50, 60, 70];
  ["2026-01-01", "2026-01-06", "2026-01-07", "2026-01-11"].forEach((day, i) =>
    db.insert(clientMetricSnapshots)
      .values({ clientId: id, kind: "monthly", capturedAt: new Date(day), healthScore: health[i] })
      .run(),
  );
  const html = renderToStaticMarkup(await SnapshotSparklines({ clientId: id }));
  expect(html).toContain('d="M 110.0,48.0 L 132.0,24.0 L 220.0,0.0"');
});
