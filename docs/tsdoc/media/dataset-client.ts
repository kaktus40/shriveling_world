/**
 * @module src/workers/dataset-client
 * Client transport and non-cancellable two-phase `DatasetController`
 * (`validate` -> clear old scene -> `prepare` -> atomic publish).
 */

import type { CoreError, DatasetSource } from "../contracts/index.js";
import type {
  CsvDialectOverride,
  EnrichmentIndex,
  PreparedDataset,
} from "../core/data/index.js";
import type {
  DatasetWorkerPhase,
  DatasetWorkerProgressMessage,
  DatasetWorkerRequest,
  DatasetWorkerResponse,
} from "./dataset-worker.js";

/** Prepared dataset bundle published atomically to the core/UI. */
export interface PreparedDatasetBundle {
  readonly prepared: PreparedDataset;
  readonly enrichmentIndex: EnrichmentIndex;
}

/** Transport interface abstracting in-memory and browser Web Worker clients. */
export interface DatasetWorkerClient {
  validate(
    source: DatasetSource,
    dialectOverrides?: Readonly<Record<string, CsvDialectOverride>>,
  ): Promise<{ readonly phase: "validated" }>;
  prepare(retainRawCsvForDebug?: boolean): Promise<PreparedDatasetBundle>;
  discard(): Promise<void>;
  dispose(): void;
}

/** Controller state exposed to UI/session layers. */
export interface DatasetControllerState {
  readonly status: "idle" | "validating" | "preparing" | "ready" | "error";
  readonly published: PreparedDatasetBundle | null;
  readonly error: CoreError | null;
}

/** Options for `createDatasetController`. */
export interface DatasetControllerOptions {
  readonly client: DatasetWorkerClient;
  readonly onClearScene?: () => void;
  readonly onPublish?: (bundle: PreparedDatasetBundle) => void;
  readonly onProgress?: (phase: DatasetWorkerPhase) => void;
}

/**
 * Creates an in-memory `DatasetWorkerClient` backed directly by a worker handler
 * (used in Node unit/integration tests without a browser Worker).
 */
export function createInMemoryDatasetClient(
  createHandler: (
    post: (msg: DatasetWorkerProgressMessage | DatasetWorkerResponse) => void,
  ) => {
    handleMessage: (
      req: DatasetWorkerRequest,
    ) => Promise<DatasetWorkerResponse>;
  },
  onProgress?: (phase: DatasetWorkerPhase) => void,
): DatasetWorkerClient {
  let nextId = 1;
  const handler = createHandler((msg) => {
    if (msg.type === "progress") {
      onProgress?.(msg.phase);
    }
  });

  return {
    async validate(source, dialectOverrides) {
      const res = await handler.handleMessage({
        id: nextId++,
        type: "validate",
        source,
        dialectOverrides,
      });
      if (res.type === "error") {
        throw res.error;
      }
      return { phase: "validated" };
    },
    async prepare(retainRawCsvForDebug) {
      const res = await handler.handleMessage({
        id: nextId++,
        type: "prepare",
        retainRawCsvForDebug,
      });
      if (res.type === "error") {
        throw res.error;
      }
      if (res.type !== "prepared") {
        throw {
          code: "RUNTIME_FAILURE",
          message: `Unexpected worker response "${res.type}"`,
          fatal: true,
        } satisfies CoreError;
      }
      return {
        prepared: res.prepared,
        enrichmentIndex: res.enrichmentIndex,
      };
    },
    async discard() {
      await handler.handleMessage({ id: nextId++, type: "discard" });
    },
    dispose() {
      void handler.handleMessage({ id: nextId++, type: "dispose" });
    },
  };
}

/**
 * Creates a `DatasetWorkerClient` backed by a real browser `Worker`.
 */
export function createBrowserWorkerDatasetClient(
  worker: Worker,
  onProgress?: (phase: DatasetWorkerPhase) => void,
): DatasetWorkerClient {
  let nextId = 1;
  const pending = new Map<
    number,
    {
      resolve: (res: DatasetWorkerResponse) => void;
      reject: (err: unknown) => void;
    }
  >();

  worker.onmessage = (
    event: MessageEvent<DatasetWorkerProgressMessage | DatasetWorkerResponse>,
  ) => {
    const msg = event.data;
    if (msg.type === "progress") {
      onProgress?.(msg.phase);
      return;
    }
    const entry = pending.get(msg.id);
    if (!entry) {
      return;
    }
    pending.delete(msg.id);
    if (msg.type === "error") {
      entry.reject(msg.error);
    } else {
      entry.resolve(msg);
    }
  };

  function rejectAllPending(message: string): void {
    const err: CoreError = {
      code: "RUNTIME_FAILURE",
      message,
      fatal: true,
      phase: "worker",
    };
    for (const entry of pending.values()) {
      entry.reject(err);
    }
    pending.clear();
  }

  worker.onerror = (event: ErrorEvent) => {
    rejectAllPending(`Worker runtime error: ${event.message || "unknown"}`);
  };

  worker.onmessageerror = () => {
    rejectAllPending("Worker message deserialization failed");
  };

  function send(req: DatasetWorkerRequest): Promise<DatasetWorkerResponse> {
    return new Promise((resolve, reject) => {
      pending.set(req.id, { resolve, reject });
      worker.postMessage(req);
    });
  }

  return {
    async validate(source, dialectOverrides) {
      await send({ id: nextId++, type: "validate", source, dialectOverrides });
      return { phase: "validated" };
    },
    async prepare(retainRawCsvForDebug) {
      const res = await send({
        id: nextId++,
        type: "prepare",
        retainRawCsvForDebug,
      });
      if (res.type !== "prepared") {
        throw {
          code: "RUNTIME_FAILURE",
          message: `Unexpected worker response "${res.type}"`,
          fatal: true,
        } satisfies CoreError;
      }
      return {
        prepared: res.prepared,
        enrichmentIndex: res.enrichmentIndex,
      };
    },
    async discard() {
      await send({ id: nextId++, type: "discard" });
    },
    dispose() {
      pending.clear();
      worker.terminate();
    },
  };
}

/**
 * Creates the non-cancellable dataset loading controller (`REQ-DATA-008..010`).
 *
 * - Keeps previous published dataset visible during `validate`.
 * - Clears old scene and drops previous dataset once `validate` succeeds.
 * - Atomically publishes new dataset only on `prepare` success.
 */
export function createDatasetController(options: DatasetControllerOptions) {
  let state: DatasetControllerState = {
    status: "idle",
    published: null,
    error: null,
  };
  let busy = false;

  async function executeLoad(
    source: DatasetSource,
    dialectOverrides?: Readonly<Record<string, CsvDialectOverride>>,
    retainRawCsvForDebug?: boolean,
  ): Promise<PreparedDatasetBundle> {
    if (busy) {
      const err: CoreError = {
        code: "RUNTIME_FAILURE",
        message:
          "Dataset loading is already in progress and cannot be cancelled",
        fatal: false,
        phase: "load",
      };
      throw err;
    }

    busy = true;
    const prevPublished = state.published;
    state = { status: "validating", published: prevPublished, error: null };

    try {
      await options.client.validate(source, dialectOverrides);
    } catch (error) {
      busy = false;
      const coreErr = error as CoreError;
      state = {
        status: prevPublished ? "ready" : "error",
        published: prevPublished,
        error: coreErr,
      };
      throw coreErr;
    }

    // Structural validation succeeded: clear old scene & drop old dataset (no rollback)
    options.onClearScene?.();
    state = { status: "preparing", published: null, error: null };

    try {
      const bundle = await options.client.prepare(retainRawCsvForDebug);
      state = { status: "ready", published: bundle, error: null };
      options.onPublish?.(bundle);
      busy = false;
      return bundle;
    } catch (error) {
      busy = false;
      const coreErr = error as CoreError;
      state = { status: "error", published: null, error: coreErr };
      throw coreErr;
    }
  }

  return {
    getState(): DatasetControllerState {
      return state;
    },
    loadDataset: executeLoad,
    replaceDataset: executeLoad,
    dispose(): void {
      options.client.dispose();
    },
  };
}
