// Progress domain types.

export type ProgressStatus = "not_started" | "in_progress" | "completed";

export interface ProgressSummary {
  /** Eligible (published + visible + non-deleted, ancestors likewise) descendant units. */
  total: number;
  completed: number;
  /** Bounded 0..100 integer. 0 when there are no eligible units. */
  percentage: number;
}

export type ProgressErrorCode =
  | "not_authenticated"
  | "invalid_status"
  | "not_found"
  | "wrong_node_type"
  | "not_visible"
  | "not_enrolled";

export interface ProgressFailure {
  ok: false;
  code: ProgressErrorCode;
}

export interface MarkProgressSuccess {
  ok: true;
  status: ProgressStatus;
}

export type MarkProgressResult = MarkProgressSuccess | ProgressFailure;

export const PROGRESS_STATUSES: readonly ProgressStatus[] = [
  "not_started",
  "in_progress",
  "completed",
];

export function isProgressStatus(value: unknown): value is ProgressStatus {
  return typeof value === "string" && (PROGRESS_STATUSES as readonly string[]).includes(value);
}
