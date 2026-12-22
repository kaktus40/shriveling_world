/**
 * Dataset worker message handler (parse -> validate -> prepare).
 * Runs the ingestion pipeline in two phases so application orchestration can
 * keep the previous dataset visible during structural validation and clear old
 * scene resources before preparation. Progress messages are emitted before
 * each phase; pending raw CSV data is released after preparation (success or
 * failure), on discard/dispose, or after an inactivity timeout.
 */
import type { ErrorCode } from "../contracts/errors";
import type { CsvDiagnostic, CsvTable } from "../core/data/csv-parse";
import { parseCsvFiles } from "../core/data/csv-parse";
import type {
  ClassifiedDatasetFiles,
  DatasetFileInput,
} from "../core/data/dataset-files";
import { classifyDatasetFiles } from "../core/data/dataset-files";
import {
  buildEnrichmentIndex,
  type EnrichmentIndex,
} from "../core/data/enrichment-index";
import { DataError } from "../core/data/errors";
import type { PreparedData } from "../core/data/prepared-data";
import { prepareDataset } from "../core/data/prepared-data";
import { validateDataset } from "../core/data/validation";

/** Pipeline phase reported with progress and failures. */
export type DatasetWorkerPhase =
  | "classify"
  | "parse"
  | "validate"
  | "prepare"
  | "enrichment";

/** Serializable failure payload returned by the worker. */
export interface DatasetWorkerErrorPayload {
  readonly code: ErrorCode;
  readonly message: string;
  readonly source?: string;
  readonly fatal: boolean;
  readonly phase: DatasetWorkerPhase;
  readonly diagnostics: readonly CsvDiagnostic[];
}

/** Complete prepared dataset produced by the worker. */
export interface DatasetWorkerResult {
  readonly prepared: PreparedData;
  readonly enrichment: EnrichmentIndex;
  /** Optional GeoJSON sources preserved for later geographic generators. */
  readonly geojson: readonly DatasetFileInput[];
}

/** Requests accepted by the dataset worker boundary. */
export type DatasetWorkerMessage =
  | {
      readonly type: "validate";
      readonly requestId: number;
      readonly files: readonly DatasetFileInput[];
      readonly retainRawCsv?: boolean;
    }
  | { readonly type: "prepare"; readonly requestId: number }
  | { readonly type: "discard"; readonly requestId: number };

/** Responses emitted by the dataset worker boundary. */
export type DatasetWorkerResponse =
  | {
      readonly type: "progress";
      readonly requestId: number;
      readonly phase: DatasetWorkerPhase;
    }
  | { readonly type: "validated"; readonly requestId: number }
  | {
      readonly type: "prepared";
      readonly requestId: number;
      readonly result: DatasetWorkerResult;
    }
  | { readonly type: "discarded"; readonly requestId: number }
  | {
      readonly type: "error";
      readonly requestId: number;
      readonly error: DatasetWorkerErrorPayload;
    };

/** Configuration for the stateful worker handler. */
export interface DatasetWorkerHandlerOptions {
  /** Inactivity delay before an unprepared validated request is released. */
  readonly pendingTimeoutMs?: number;
}

/** Stateful worker handler; one instance per worker boundary. */
export interface DatasetWorkerHandler {
  handle(
    message: DatasetWorkerMessage,
    emitProgress?: (response: DatasetWorkerResponse) => void,
  ): DatasetWorkerResponse;
  /** Number of validated requests still holding raw CSV input. */
  pendingCount(): number;
  dispose(): void;
}

interface PendingDataset {
  readonly classified: ClassifiedDatasetFiles;
  readonly tables: readonly CsvTable[];
  readonly retainRawCsv: boolean;
  readonly timeout: ReturnType<typeof setTimeout>;
}

const DEFAULT_PENDING_TIMEOUT_MS = 30_000;

function errorPayload(
  error: unknown,
  phase: DatasetWorkerPhase,
  diagnostics: readonly CsvDiagnostic[] = [],
): DatasetWorkerErrorPayload {
  if (error instanceof DataError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.source === undefined ? {} : { source: error.source }),
      fatal: error.fatal,
      phase,
      diagnostics,
    };
  }
  return {
    code: "DATASET_INVALID",
    message: error instanceof Error ? error.message : String(error),
    fatal: true,
    phase,
    diagnostics,
  };
}

function errorResponse(
  requestId: number,
  error: unknown,
  phase: DatasetWorkerPhase,
  diagnostics: readonly CsvDiagnostic[] = [],
): DatasetWorkerResponse {
  return {
    type: "error",
    requestId,
    error: errorPayload(error, phase, diagnostics),
  };
}

function enrichmentTablesFor(
  classified: ClassifiedDatasetFiles,
  tables: readonly CsvTable[],
): CsvTable[] {
  const byName = new Map(tables.map((table) => [table.name, table]));
  return classified.enrichments.map((file) => {
    const table = byName.get(file.name);
    if (!table) {
      throw new DataError(
        "DATASET_INVALID",
        `Missing parsed enrichment table: ${file.name}`,
        { source: file.name, fatal: true },
      );
    }
    return table;
  });
}

/**
 * Creates a stateful dataset worker handler.
 * The caller sends `validate`, then `prepare` after clearing old scene
 * resources, or `discard` to clean a validated request without preparation.
 * @param options - Optional pending-request inactivity timeout.
 * @returns Handler with explicit pending raw-data tracking for tests.
 */
export function createDatasetWorkerHandler(
  options: DatasetWorkerHandlerOptions = {},
): DatasetWorkerHandler {
  const pending = new Map<number, PendingDataset>();
  const pendingTimeoutMs =
    options.pendingTimeoutMs ?? DEFAULT_PENDING_TIMEOUT_MS;

  const clearPending = (requestId: number): PendingDataset | undefined => {
    const entry = pending.get(requestId);
    if (!entry) return undefined;
    clearTimeout(entry.timeout);
    pending.delete(requestId);
    return entry;
  };

  const validate = (
    requestId: number,
    files: readonly DatasetFileInput[],
    retainRawCsv: boolean,
    emitProgress?: (response: DatasetWorkerResponse) => void,
  ): DatasetWorkerResponse => {
    const progress = (phase: DatasetWorkerPhase) =>
      emitProgress?.({ type: "progress", requestId, phase });
    let classified: ClassifiedDatasetFiles;
    progress("classify");
    try {
      classified = classifyDatasetFiles(files);
    } catch (error) {
      return errorResponse(requestId, error, "classify");
    }
    let parsed: ReturnType<typeof parseCsvFiles>;
    progress("parse");
    try {
      parsed = parseCsvFiles(files);
    } catch (error) {
      return errorResponse(requestId, error, "parse");
    }
    if (!parsed.ok || parsed.diagnostics.length > 0) {
      return {
        type: "error",
        requestId,
        error: {
          code: "DATASET_INVALID",
          message: `CSV structural errors: ${parsed.diagnostics.length} diagnostic(s)`,
          ...(parsed.diagnostics[0]?.file === undefined
            ? {}
            : { source: parsed.diagnostics[0].file }),
          fatal: true,
          phase: "parse",
          diagnostics: parsed.diagnostics,
        },
      };
    }
    let report: ReturnType<typeof validateDataset>;
    progress("validate");
    try {
      report = validateDataset(classified, parsed.tables);
    } catch (error) {
      return errorResponse(requestId, error, "validate");
    }
    if (!report.ok) {
      return {
        type: "error",
        requestId,
        error: {
          code: "DATASET_INVALID",
          message: `Dataset validation failed: ${report.diagnostics.length} diagnostic(s)`,
          ...(report.diagnostics[0]?.file === undefined
            ? {}
            : { source: report.diagnostics[0].file }),
          fatal: true,
          phase: "validate",
          diagnostics: report.diagnostics,
        },
      };
    }
    clearPending(requestId);
    const timeout = setTimeout(() => {
      pending.delete(requestId);
    }, pendingTimeoutMs);
    (timeout as unknown as { readonly unref?: () => void }).unref?.();
    pending.set(requestId, {
      classified,
      tables: parsed.tables,
      retainRawCsv,
      timeout,
    });
    return { type: "validated", requestId };
  };

  const prepare = (
    requestId: number,
    emitProgress?: (response: DatasetWorkerResponse) => void,
  ): DatasetWorkerResponse => {
    const progress = (phase: DatasetWorkerPhase) =>
      emitProgress?.({ type: "progress", requestId, phase });
    const entry = clearPending(requestId);
    if (!entry) {
      return errorResponse(
        requestId,
        new DataError(
          "DATASET_INVALID",
          `No validated dataset pending for request ${requestId}`,
          { fatal: true },
        ),
        "prepare",
      );
    }
    // Pending references are already dropped; raw CSV is released after this
    // call unless the caller explicitly requested debug retention.
    let prepared: PreparedData;
    progress("prepare");
    try {
      prepared = prepareDataset(entry.classified, entry.tables, {
        retainRawCsv: entry.retainRawCsv,
      });
    } catch (error) {
      return errorResponse(requestId, error, "prepare");
    }
    let enrichment: EnrichmentIndex;
    progress("enrichment");
    try {
      enrichment = buildEnrichmentIndex(
        prepared,
        enrichmentTablesFor(entry.classified, entry.tables),
      );
    } catch (error) {
      return errorResponse(requestId, error, "enrichment");
    }
    return {
      type: "prepared",
      requestId,
      result: {
        prepared,
        enrichment,
        geojson: entry.classified.geojson,
      },
    };
  };

  return {
    handle(message, emitProgress) {
      switch (message.type) {
        case "validate":
          return validate(
            message.requestId,
            message.files,
            message.retainRawCsv === true,
            emitProgress,
          );
        case "prepare":
          return prepare(message.requestId, emitProgress);
        case "discard":
          clearPending(message.requestId);
          return { type: "discarded", requestId: message.requestId };
      }
    },
    pendingCount() {
      return pending.size;
    },
    dispose() {
      for (const entry of pending.values()) clearTimeout(entry.timeout);
      pending.clear();
    },
  };
}

function pushViewBuffers(
  target: ArrayBuffer[],
  seen: Set<ArrayBuffer>,
  views: readonly (ArrayBufferView | undefined)[],
): void {
  for (const view of views) {
    if (!view) continue;
    const buffer = view.buffer;
    if (buffer instanceof ArrayBuffer && !seen.has(buffer)) {
      seen.add(buffer);
      target.push(buffer);
    }
  }
}

/**
 * Collects transferable `ArrayBuffer`s from a prepared worker response.
 * Browser workers pass this list to `postMessage` to avoid copying prepared
 * typed arrays across the worker boundary. Non-prepared responses yield `[]`.
 * @param response - Worker response to inspect.
 * @returns Unique ArrayBuffers owned by prepared/enrichment typed arrays.
 */
export function collectDatasetTransferables(
  response: DatasetWorkerResponse,
): ArrayBuffer[] {
  if (response.type !== "prepared") return [];
  const { prepared, enrichment } = response.result;
  const buffers: ArrayBuffer[] = [];
  const seen = new Set<ArrayBuffer>();
  pushViewBuffers(buffers, seen, [
    prepared.cities.cityCode,
    prepared.cities.latitudeRad,
    prepared.cities.longitudeRad,
    prepared.cities.radiusMeters,
    prepared.modes.code,
    prepared.modes.terrestrial,
  ]);
  for (const series of prepared.speeds.pointsByMode) {
    pushViewBuffers(buffers, seen, [series.years, series.speedMps]);
  }
  pushViewBuffers(buffers, seen, [
    prepared.network.cityOriIndex,
    prepared.network.cityDesIndex,
    prepared.network.modeIndex,
    prepared.network.eYearBegin,
    prepared.network.eYearEnd,
  ]);
  for (const table of enrichment.tables) {
    pushViewBuffers(buffers, seen, [
      table.rowCityIndex,
      table.cityRowOffsets,
      table.cityRowIndices,
    ]);
  }
  return buffers;
}
