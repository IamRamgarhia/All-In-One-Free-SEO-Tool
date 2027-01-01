"use server";

import { setSubmissionStatus as base } from "@/app/link-building/actions";
import { guardRow } from "@/lib/guard-row";
import { resourceSubmissions } from "@/db/schema";

type Status = "pending" | "submitted" | "live" | "rejected" | "lost";

/** Form-friendly wrapper that discards FormData. */
export async function setStatusForm(
  submissionId: number,
  status: Status,
): Promise<void> {
  await guardRow("edit", resourceSubmissions, submissionId);
  await base(submissionId, status);
}
