/**
 * Orchestrator error contracts.
 * Adapts validation/runtime failures to the framework-independent `CoreError`
 * shape so UI and workers can surface explicit diagnostics.
 */
import type { CoreError, ErrorCode } from "../../contracts/errors";

/** Error thrown by DAG/resource/profile validation in `src/core/orchestrator`. */
export class OrchestratorError extends Error implements CoreError {
  readonly code: ErrorCode;
  readonly details?: Readonly<Record<string, unknown>>;
  readonly source?: string;
  readonly fatal: boolean;

  /** Builds a structured error with an explicit code and optional source/diagnostics. */
  constructor(
    code: ErrorCode,
    message: string,
    options: {
      details?: Record<string, unknown>;
      source?: string;
      fatal?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "OrchestratorError";
    this.code = code;
    this.details = options.details;
    this.source = options.source;
    this.fatal = options.fatal ?? false;
  }
}
