export type ScoredAudit = {
  clientId: number | null;
  clientName: string | null;
  score: number | null;
  completedAt: Date | null;
  createdAt: Date;
};

export type LatestScore = {
  clientName: string | null;
  score: number;
  at: Date;
  /** Against this client's previous audit. Null when there isn't one. */
  delta: number | null;
  /** This client's scores, oldest first. */
  timeline: number[];
};

/**
 * The most recent score, and whose it is.
 *
 * The dashboard took the name from the newest audit of any kind and the
 * score from the newest finished one. With an AI audit still running for
 * one client, that printed the other client's 99 under a site that scored
 * 94. It also subtracted one client's score from another's and called the
 * result "vs previous". Everything here comes from a single client.
 *
 * Expects completed crawler audits, newest first.
 */
export function summariseLatestScore(audits: ScoredAudit[]): LatestScore | null {
  const newest = audits.find((a) => a.score !== null);
  if (!newest) return null;
  const scores = audits
    .filter((a) => a.clientId === newest.clientId && a.score !== null)
    .map((a) => a.score as number);
  return {
    clientName: newest.clientName,
    score: scores[0],
    at: newest.completedAt ?? newest.createdAt,
    delta: scores.length > 1 ? scores[0] - scores[1] : null,
    timeline: [...scores].reverse(),
  };
}
