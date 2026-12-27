import { describe, expect, it } from "vitest";
import { summariseLatestScore, type ScoredAudit } from "./latest-score";

const audit = (
  clientId: number,
  score: number | null,
  minutesAgo: number,
): ScoredAudit => ({
  clientId,
  clientName: `Client ${clientId}`,
  score,
  completedAt: new Date(Date.UTC(2026, 11, 27, 3, 60 - minutesAgo)),
  createdAt: new Date(Date.UTC(2026, 11, 27, 3, 0)),
});

describe("summariseLatestScore", () => {
  it("keeps the name and the score from the same audit", () => {
    const r = summariseLatestScore([audit(39, 99, 1), audit(4, 94, 5)]);
    expect(r).toMatchObject({ clientName: "Client 39", score: 99 });
  });

  it("never compares one client with another", () => {
    const r = summariseLatestScore([audit(39, 99, 1), audit(4, 40, 5)]);
    expect(r?.delta).toBeNull();
    expect(r?.timeline).toEqual([99]);
  });

  it("compares with the same client's previous audit", () => {
    const r = summariseLatestScore([
      audit(39, 99, 1),
      audit(4, 94, 5),
      audit(39, 40, 9),
    ]);
    expect(r?.delta).toBe(59);
    expect(r?.timeline).toEqual([40, 99]);
  });

  it("skips an audit that has no score", () => {
    const r = summariseLatestScore([audit(4, null, 1), audit(39, 99, 5)]);
    expect(r).toMatchObject({ clientName: "Client 39", score: 99 });
    expect(summariseLatestScore([audit(4, null, 1)])).toBeNull();
  });
});
