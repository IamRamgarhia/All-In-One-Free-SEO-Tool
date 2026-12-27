/**
 * What counts as outstanding work.
 *
 * Six places asked this question as `status !== "done"`, which quietly
 * made every *skipped* task outstanding again — including on the client
 * portal and in the generated report, where a task we decided against
 * came back as a recommendation. One predicate, one meaning.
 */

export type TaskStatus = "todo" | "in_progress" | "done" | "skipped";

/** The open statuses, for SQL: `inArray(tasks.status, OPEN_TASK_STATUSES)`. */
export const OPEN_TASK_STATUSES: TaskStatus[] = ["todo", "in_progress"];

/** Still to do. Skipped is a decision, so it is not open. */
export function isOpenTask(status: string): boolean {
  return status === "todo" || status === "in_progress";
}

/**
 * Open work worth showing the client. The 30-day calendar is the
 * freelancer's own schedule: "Connect Google Search Console" and "Weekly
 * review" were being sent to clients as recommendations.
 */
export function isClientFacingTask(task: { status: string; source: string | null }): boolean {
  return isOpenTask(task.status) && task.source !== "auto_calendar";
}

/** Dealt with — either finished or deliberately not doing it. */
export function isClosedTask(status: string): boolean {
  return !isOpenTask(status);
}
