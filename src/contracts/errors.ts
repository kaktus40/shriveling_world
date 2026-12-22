/**
 * Core error contracts.
 * Provides a typed error payload for validation/runtime failures surfaced by
 * session/orchestrator APIs and events.
 */

export type ErrorCode =
  | "DATASET_INVALID"
  | "DATASET_AMBIGUOUS_DIALECT"
  | "MANIFEST_INVALID"
  | "RUNTIME_PROFILE_UNAVAILABLE"
  | "RUNTIME_FAILURE";

/** Structured error payload; `source` retains filename and source line when applicable. */
export interface CoreError {
  code: ErrorCode;
  message: string;
  details?: Readonly<Record<string, unknown>>;
  source?: string;
  fatal: boolean;
}
