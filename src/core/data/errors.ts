/**
 * Data-layer error contract.
 * Converts dataset ingestion failures into the framework-independent `CoreError`
 * shape with filename/source-line diagnostics when applicable.
 */
import type { CoreError, ErrorCode } from "../../contracts/errors";

/** Structured error raised by dataset classification, CSV parsing, and validation. */
export class DataError extends Error implements CoreError {
  readonly code: ErrorCode;
  readonly details?: Readonly<Record<string, unknown>>;
  readonly source?: string;
  readonly fatal: boolean;

  /** Builds a structured data error with explicit code and diagnostics. */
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
    this.name = "DataError";
    this.code = code;
    this.details = options.details;
    this.source = options.source;
    this.fatal = options.fatal ?? false;
  }
}
