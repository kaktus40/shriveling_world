/**
 * @module src/workers/dataset-worker
 * Message-based two-phase dataset worker handler (`validate` -> `prepare`)
 * emitting per-phase progress, collecting `Transferable` typed-array buffers,
 * and releasing pending raw CSV inputs on completion, discard, or timeout.
 */

import {
  type CoreError,
  type CsvSourceInput,
  type DatasetSource,
  isCoreError,
} from "../contracts/index.js";
import {
  buildEnrichmentIndex,
  type ClassifiedDatasetCsvs,
  type CsvDialectOverride,
  classifyDatasetCsvs,
  type EnrichmentIndex,
  type PreparedDataset,
  prepareDataset,
  type ValidatedDataset,
  validateDataset,
} from "../core/data/index.js";

/** Ordered phases emitted during two-phase dataset loading. */
export type DatasetWorkerPhase =
  | "classify"
  | "parse"
  | "validate"
  | "prepare"
  | "enrichment";

/** Progress event posted by the dataset worker. */
export interface DatasetWorkerProgressMessage {
  readonly type: "progress";
  readonly phase: DatasetWorkerPhase;
}

/** Incoming worker request union. */
export type DatasetWorkerRequest =
  | {
      readonly id: number;
      readonly type: "validate";
      readonly source: DatasetSource;
      readonly dialectOverrides?: Readonly<Record<string, CsvDialectOverride>>;
    }
  | {
      readonly id: number;
      readonly type: "prepare";
      readonly retainRawCsvForDebug?: boolean;
    }
  | { readonly id: number; readonly type: "discard" }
  | { readonly id: number; readonly type: "dispose" };

/** Outgoing worker response union. */
export type DatasetWorkerResponse =
  | { readonly id: number; readonly type: "validated" }
  | {
      readonly id: number;
      readonly type: "prepared";
      readonly prepared: PreparedDataset;
      readonly enrichmentIndex: EnrichmentIndex;
      readonly transferables: readonly Transferable[];
    }
  | { readonly id: number; readonly type: "discarded" }
  | { readonly id: number; readonly type: "error"; readonly error: CoreError };

/**
 * Collects unique `ArrayBuffer` instances from a prepared dataset for zero-copy
 * `postMessage` worker transfer.
 *
 * @param prepared - Prepared dataset containing typed arrays.
 * @param enrichmentIndex - CSR enrichment index.
 * @returns Deduplicated list of transferable `ArrayBuffer`s.
 */
export function collectDatasetTransferables(
  prepared: PreparedDataset,
  enrichmentIndex: EnrichmentIndex,
): Transferable[] {
  const buffers = new Set<ArrayBuffer>([
    prepared.cityCodes.buffer as ArrayBuffer,
    prepared.cityLonLatRadians.buffer as ArrayBuffer,
    prepared.modeCodes.buffer as ArrayBuffer,
    prepared.modeTerrestrialFlags.buffer as ArrayBuffer,
    prepared.edgeOriginIndexes.buffer as ArrayBuffer,
    prepared.edgeDestIndexes.buffer as ArrayBuffer,
    prepared.edgeModeDenseIndexes.buffer as ArrayBuffer,
    prepared.edgeYearBegins.buffer as ArrayBuffer,
    prepared.edgeYearEnds.buffer as ArrayBuffer,
  ]);
  for (const table of enrichmentIndex.tables) {
    buffers.add(table.cityOffsets.buffer as ArrayBuffer);
    buffers.add(table.cityCounts.buffer as ArrayBuffer);
  }
  return [...buffers];
}

/** Options for `createDatasetWorkerHandler`. */
export interface DatasetWorkerHandlerOptions {
  readonly postMessage: (
    message: DatasetWorkerProgressMessage | DatasetWorkerResponse,
    transfer?: Transferable[],
  ) => void;
  readonly pendingTimeoutMs?: number;
}

/**
 * Creates a testable, framework-independent dataset worker message handler.
 *
 * @param options - Message poster and optional inactivity timeout (default 30 s).
 * @returns Handler exposing `handleMessage(req)`.
 */
export function createDatasetWorkerHandler(
  options: DatasetWorkerHandlerOptions,
) {
  const timeoutMs = options.pendingTimeoutMs ?? 30_000;
  let pendingValidated: ValidatedDataset | null = null;
  let pendingRawCsv: readonly CsvSourceInput[] | null = null;
  let inactivityTimer: ReturnType<typeof setTimeout> | null = null;

  function clearPending(): void {
    pendingValidated = null;
    pendingRawCsv = null;
    if (inactivityTimer !== null) {
      clearTimeout(inactivityTimer);
      inactivityTimer = null;
    }
  }

  function scheduleTimeout(): void {
    if (inactivityTimer !== null) {
      clearTimeout(inactivityTimer);
    }
    inactivityTimer = setTimeout(() => {
      clearPending();
    }, timeoutMs);
  }

  function emitPhase(phase: DatasetWorkerPhase): void {
    options.postMessage({ type: "progress", phase });
  }

  return {
    async handleMessage(
      req: DatasetWorkerRequest,
    ): Promise<DatasetWorkerResponse> {
      if (req.type === "discard" || req.type === "dispose") {
        clearPending();
        return { id: req.id, type: "discarded" };
      }

      if (req.type === "validate") {
        clearPending();
        try {
          emitPhase("classify");
          emitPhase("parse");
          const classified: ClassifiedDatasetCsvs = classifyDatasetCsvs(
            req.source.csvFiles,
            req.dialectOverrides,
            { lenient: true },
          );
          emitPhase("validate");
          pendingValidated = validateDataset(classified, { lenient: true });
          pendingRawCsv = req.source.csvFiles;
          scheduleTimeout();
          return { id: req.id, type: "validated" };
        } catch (error) {
          clearPending();
          const coreError: CoreError = isCoreError(error)
            ? error
            : {
                code: "DATASET_INVALID",
                message: (error as Error).message,
                fatal: true,
                phase: "validate",
              };
          return { id: req.id, type: "error", error: coreError };
        }
      }

      // req.type === "prepare"
      const validated = pendingValidated;
      const rawInputs = pendingRawCsv;
      clearPending();

      if (!validated) {
        return {
          id: req.id,
          type: "error",
          error: {
            code: "DATASET_INVALID",
            message: "Cannot prepare dataset before successful validation",
            fatal: true,
            phase: "prepare",
          },
        };
      }

      try {
        emitPhase("prepare");
        const prepared = prepareDataset(validated, {
          rawCsvInputs: rawInputs ?? undefined,
          retainRawCsvForDebug: req.retainRawCsvForDebug,
        });
        emitPhase("enrichment");
        const enrichmentIndex = buildEnrichmentIndex(
          validated.enrichments,
          prepared.cityIndexByCode,
          prepared.cityCodes.length,
        );
        const transferables = collectDatasetTransferables(
          prepared,
          enrichmentIndex,
        );
        return {
          id: req.id,
          type: "prepared",
          prepared,
          enrichmentIndex,
          transferables,
        };
      } catch (error) {
        const coreError: CoreError = isCoreError(error)
          ? { ...error, phase: "prepare" }
          : {
              code: "DATASET_INVALID",
              message: (error as Error).message,
              fatal: true,
              phase: "prepare",
            };
        return { id: req.id, type: "error", error: coreError };
      }
    },
  };
}
