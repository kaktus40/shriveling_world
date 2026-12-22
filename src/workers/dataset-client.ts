/**
 * Async dataset worker client and transports.
 * Abstracts the message channel behind a small transport interface so Node
 * integration tests use an in-process transport and browsers use a real
 * module Worker with the same request/response contract. Progress messages
 * are delivered to per-call callbacks; loading requests have no cancel call.
 */
import type { DatasetFileInput } from "../core/data/dataset-files";
import { DataError } from "../core/data/errors";
import type {
  DatasetWorkerErrorPayload,
  DatasetWorkerHandler,
  DatasetWorkerMessage,
  DatasetWorkerPhase,
  DatasetWorkerResponse,
  DatasetWorkerResult,
} from "./dataset-worker";

/** Message transport used by the dataset worker client. */
export interface DatasetWorkerTransport {
  post(message: DatasetWorkerMessage): void;
  onMessage(listener: (response: DatasetWorkerResponse) => void): () => void;
  terminate?(): void;
}

/** Per-call progress callback invoked for each pipeline phase. */
export type DatasetProgressListener = (phase: DatasetWorkerPhase) => void;

/** Request options for worker validation. */
export interface DatasetValidateOptions {
  readonly retainRawCsv?: boolean;
  readonly onProgress?: DatasetProgressListener;
}

/** Request options for worker preparation. */
export interface DatasetPrepareOptions {
  readonly onProgress?: DatasetProgressListener;
}

/** Promise-based dataset worker client; loading requests have no cancel call. */
export interface DatasetWorkerClient {
  validate(
    files: readonly DatasetFileInput[],
    options?: DatasetValidateOptions,
  ): Promise<number>;
  prepare(
    requestId: number,
    options?: DatasetPrepareOptions,
  ): Promise<DatasetWorkerResult>;
  discard(requestId: number): void;
  dispose(): void;
}

function dataErrorFromPayload(payload: DatasetWorkerErrorPayload): DataError {
  return new DataError(payload.code, payload.message, {
    ...(payload.source === undefined ? {} : { source: payload.source }),
    fatal: payload.fatal,
    details: { phase: payload.phase, diagnostics: payload.diagnostics },
  });
}

interface PendingRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: unknown) => void;
  readonly onProgress?: DatasetProgressListener;
}

/**
 * Creates a client over any message transport.
 * @param transport - In-process or browser Worker transport.
 * @returns Client exposing validate/prepare/discard/dispose (no cancel API).
 */
export function createDatasetWorkerClient(
  transport: DatasetWorkerTransport,
): DatasetWorkerClient {
  const pending = new Map<number, PendingRequest>();
  let nextId = 1;
  let disposed = false;

  const unsubscribe = transport.onMessage((response) => {
    const request = pending.get(response.requestId);
    if (!request) return;
    if (response.type === "progress") {
      request.onProgress?.(response.phase);
      return;
    }
    if (response.type === "validated") {
      pending.delete(response.requestId);
      request.resolve(response.requestId);
      return;
    }
    if (response.type === "prepared") {
      pending.delete(response.requestId);
      request.resolve(response.result);
      return;
    }
    if (response.type === "error") {
      pending.delete(response.requestId);
      request.reject(dataErrorFromPayload(response.error));
    }
  });

  const request = <T>(
    message: DatasetWorkerMessage,
    onProgress?: DatasetProgressListener,
  ): Promise<T> => {
    if (disposed) {
      return Promise.reject(
        new DataError("RUNTIME_FAILURE", "Dataset worker client is disposed", {
          fatal: true,
        }),
      );
    }
    return new Promise<T>((resolve, reject) => {
      pending.set(message.requestId, {
        resolve: resolve as (value: unknown) => void,
        reject,
        ...(onProgress === undefined ? {} : { onProgress }),
      });
      transport.post(message);
    });
  };

  return {
    validate(files, options) {
      const requestId = nextId;
      nextId += 1;
      return request<number>(
        {
          type: "validate",
          requestId,
          files,
          ...(options?.retainRawCsv === undefined
            ? {}
            : { retainRawCsv: options.retainRawCsv }),
        },
        options?.onProgress,
      );
    },
    prepare(requestId, options) {
      return request<DatasetWorkerResult>(
        { type: "prepare", requestId },
        options?.onProgress,
      );
    },
    discard(requestId) {
      if (disposed) return;
      transport.post({ type: "discard", requestId });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      for (const entry of pending.values()) {
        entry.reject(
          new DataError(
            "RUNTIME_FAILURE",
            "Dataset worker client is disposed",
            {
              fatal: true,
            },
          ),
        );
      }
      pending.clear();
      transport.terminate?.();
    },
  };
}

/**
 * Creates a synchronous in-process transport wrapping a handler.
 * Responses (including progress) are delivered immediately; returned promises
 * still resolve asynchronously through the microtask queue.
 * @param handler - Dataset worker handler instance.
 * @returns Transport usable in Node integration tests.
 */
export function createInProcessTransport(
  handler: DatasetWorkerHandler,
): DatasetWorkerTransport {
  const listeners = new Set<(response: DatasetWorkerResponse) => void>();
  const dispatch = (response: DatasetWorkerResponse) => {
    for (const listener of [...listeners]) listener(response);
  };
  return {
    post(message) {
      const response = handler.handle(message, dispatch);
      dispatch(response);
    },
    onMessage(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Creates a browser transport over a module Worker.
 * @param worker - Worker created from `dataset.worker.ts`.
 * @returns Transport forwarding messages to/from the Worker.
 */
export function createBrowserDatasetTransport(
  worker: Worker,
): DatasetWorkerTransport {
  const listeners = new Set<(response: DatasetWorkerResponse) => void>();
  const onMessage = (event: MessageEvent<DatasetWorkerResponse>) => {
    for (const listener of [...listeners]) listener(event.data);
  };
  worker.addEventListener("message", onMessage);
  return {
    post(message) {
      worker.postMessage(message);
    },
    onMessage(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    terminate() {
      worker.removeEventListener("message", onMessage);
      listeners.clear();
      worker.terminate();
    },
  };
}
