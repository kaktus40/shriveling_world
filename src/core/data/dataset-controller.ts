/**
 * Dataset loading/replacement controller.
 * Coordinates the dataset worker boundary with the published dataset state
 * and scene lifecycle: previous data stays visible during structural
 * validation, old scene resources are cleared only after validation succeeds,
 * and preparation failure leaves no partial dataset. Loading is intentionally
 * not cancellable; concurrent loads are rejected explicitly.
 */
import type { DatasetFileInput } from "./dataset-files";
import type { EnrichmentIndex } from "./enrichment-index";
import { DataError } from "./errors";
import type { PreparedData } from "./prepared-data";

/** Validated and prepared dataset ready for downstream generators/scene. */
export interface PreparedDataset {
  readonly prepared: PreparedData;
  readonly enrichment: EnrichmentIndex;
  readonly geojson: readonly DatasetFileInput[];
}

/** Loading phases reported to callers/UI as progress. */
export type DatasetLoadPhase =
  | "classify"
  | "parse"
  | "validate"
  | "prepare"
  | "enrichment";

/** Options shared by dataset load/replace calls. */
export interface DatasetLoadOptions {
  readonly retainRawCsv?: boolean;
  readonly onProgress?: (phase: DatasetLoadPhase) => void;
}

/** Worker port used by the controller (implemented by the worker client). */
export interface DatasetPreparationPort {
  validate(
    files: readonly DatasetFileInput[],
    options?: DatasetLoadOptions,
  ): Promise<number>;
  prepare(
    requestId: number,
    options?: Pick<DatasetLoadOptions, "onProgress">,
  ): Promise<PreparedDataset>;
  discard?(requestId: number): void;
  dispose?(): void;
}

/** Scene lifecycle port called around dataset replacement. */
export interface DatasetScenePort {
  /** Clears previous dataset primitives and releases dataset resources. */
  clearDatasetResources(): void;
  /** Applies the newly prepared dataset after preparation succeeds. */
  publishDataset?(dataset: PreparedDataset): void;
}

/** Explicit dataset loading state; there is no cancelled state. */
export type DatasetControllerState =
  | "idle"
  | "loading"
  | "ready"
  | "error"
  | "disposed";

/** Public read-only surface of the dataset controller. */
export interface DatasetController {
  readonly state: DatasetControllerState;
  readonly published: PreparedDataset | null;
  readonly lastError: DataError | null;
  readonly isLoading: boolean;
  /** Loads the initial dataset; keeps previous data during validation. */
  loadDataset(
    files: readonly DatasetFileInput[],
    options?: DatasetLoadOptions,
  ): Promise<void>;
  /** Replaces the operational dataset; same failure semantics as load. */
  replaceDataset(
    files: readonly DatasetFileInput[],
    options?: DatasetLoadOptions,
  ): Promise<void>;
  dispose(): void;
}

/** Dependencies injected into the dataset controller. */
export interface DatasetControllerConfig {
  readonly worker: DatasetPreparationPort;
  readonly scene?: DatasetScenePort;
  /** Optional phase listener called for every load/replace attempt. */
  readonly onProgress?: (phase: DatasetLoadPhase) => void;
}

function disposedError(): DataError {
  return new DataError(
    "RUNTIME_FAILURE",
    "Dataset controller has been disposed",
    {
      fatal: true,
    },
  );
}

function toControllerError(error: unknown): DataError {
  if (error instanceof DataError) return error;
  return new DataError(
    "RUNTIME_FAILURE",
    error instanceof Error ? error.message : String(error),
    {
      fatal: true,
      details: { cause: error },
    },
  );
}

class DatasetControllerImpl implements DatasetController {
  private readonly worker: DatasetPreparationPort;
  private readonly scene?: DatasetScenePort;
  private readonly onProgress?: (phase: DatasetLoadPhase) => void;
  private _state: DatasetControllerState = "idle";
  private _published: PreparedDataset | null = null;
  private _lastError: DataError | null = null;
  private inFlight = false;

  constructor(config: DatasetControllerConfig) {
    this.worker = config.worker;
    this.scene = config.scene;
    this.onProgress = config.onProgress;
  }

  get state(): DatasetControllerState {
    return this._state;
  }

  get published(): PreparedDataset | null {
    return this._published;
  }

  get lastError(): DataError | null {
    return this._lastError;
  }

  get isLoading(): boolean {
    return this.inFlight;
  }

  loadDataset(
    files: readonly DatasetFileInput[],
    options?: DatasetLoadOptions,
  ): Promise<void> {
    return this.run(files, options);
  }

  replaceDataset(
    files: readonly DatasetFileInput[],
    options?: DatasetLoadOptions,
  ): Promise<void> {
    return this.run(files, options);
  }

  private isDisposed(): boolean {
    return this._state === "disposed";
  }

  dispose(): void {
    if (this.isDisposed()) return;
    this._state = "disposed";
    const hadDataset = this._published !== null;
    this._published = null;
    if (hadDataset) {
      try {
        this.scene?.clearDatasetResources();
      } catch (error) {
        this._lastError = toControllerError(error);
      }
    }
    this.worker.dispose?.();
  }

  private async run(
    files: readonly DatasetFileInput[],
    options?: DatasetLoadOptions,
  ): Promise<void> {
    if (this.isDisposed()) throw disposedError();
    if (this.inFlight) {
      throw new DataError(
        "RUNTIME_FAILURE",
        "Dataset load already in progress; loading is not cancellable",
        { fatal: true },
      );
    }
    this.inFlight = true;
    this._state = "loading";
    this._lastError = null;
    let requestId: number | undefined;
    const onProgress = options?.onProgress ?? this.onProgress;
    try {
      requestId = await this.worker.validate(files, {
        ...(options?.retainRawCsv === undefined
          ? {}
          : { retainRawCsv: options.retainRawCsv }),
        ...(onProgress === undefined ? {} : { onProgress }),
      });
      if (this.isDisposed()) {
        this.worker.discard?.(requestId);
        throw disposedError();
      }
      // Structural validation has succeeded: from here on there is no
      // rollback to the previous dataset. Clear old scene resources first.
      this._published = null;
      try {
        this.scene?.clearDatasetResources();
      } catch (error) {
        this.worker.discard?.(requestId);
        throw error;
      }
      const dataset = await this.worker.prepare(
        requestId,
        onProgress === undefined ? undefined : { onProgress },
      );
      requestId = undefined;
      if (this.isDisposed()) throw disposedError();
      this._published = dataset;
      this.scene?.publishDataset?.(dataset);
      this._state = "ready";
      this._lastError = null;
    } catch (error) {
      const dataError = toControllerError(error);
      this._lastError = dataError;
      if (!this.isDisposed()) this._state = "error";
      throw dataError;
    } finally {
      this.inFlight = false;
    }
  }
}

/**
 * Creates a dataset controller backed by a worker port and optional scene.
 * @param config - Worker preparation port and scene lifecycle hooks.
 * @returns Controller exposing load/replace/dispose and explicit state.
 */
export function createDatasetController(
  config: DatasetControllerConfig,
): DatasetController {
  return new DatasetControllerImpl(config);
}
