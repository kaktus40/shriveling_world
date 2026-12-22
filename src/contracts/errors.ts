/**
 * @module src/contracts/errors
 * Typed error and CSV diagnostic contracts shared across core, workers, and UI.
 */

import { CORE_ERROR_CODES, type CoreErrorCode } from "./constants.js";

/** Diagnostic severity level. */
export type DiagnosticLevel = "error" | "warning" | "info";

/**
 * Structured CSV or dataset diagnostic retaining exact source location.
 */
export interface CsvDiagnostic {
  readonly level: DiagnosticLevel;
  readonly message: string;
  readonly file: string;
  readonly line?: number;
  readonly column?: string;
  readonly value?: string;
}

/**
 * Typed error surface emitted by ShrivelingCore, Orchestrator, and dataset workers.
 */
export interface CoreError {
  readonly code: CoreErrorCode;
  readonly message: string;
  readonly fatal: boolean;
  readonly source?: string;
  readonly phase?: string;
  readonly diagnostics?: readonly CsvDiagnostic[];
}

/**
 * Runtime type guard for `CoreError` objects.
 *
 * @param value - Unknown value to inspect.
 * @returns `true` when `value` conforms to the `CoreError` contract.
 */
export function isCoreError(value: unknown): value is CoreError {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" &&
    (CORE_ERROR_CODES as readonly string[]).includes(candidate.code) &&
    typeof candidate.message === "string" &&
    typeof candidate.fatal === "boolean"
  );
}
