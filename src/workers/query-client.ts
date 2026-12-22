/**
 * @module src/workers/query-client
 * Debounced (`250 ms`) query controller enforcing latest-request-wins stale-result
 * suppression (`L22-QUERY`, `REQ-ORCH-006`, `REQ-UI-007`).
 */

import type {
  CityQueryFilter,
  CityQueryResultItem,
} from "../compute/generators/query-index-runtime/generator.js";
import type {
  QueryWorkerRequest,
  QueryWorkerResponse,
} from "./query-worker.js";

/** Transport abstraction for query requests (Worker or in-process test harness). */
export interface QueryTransport {
  postQuery(
    request: Extract<QueryWorkerRequest, { type: "query" }>,
  ): Promise<QueryWorkerResponse>;
}

/** Options for `createQueryController`. */
export interface QueryControllerOptions {
  readonly transport: QueryTransport;
  readonly debounceMs?: number;
  readonly onResults: (results: readonly CityQueryResultItem[]) => void;
}

/**
 * Creates a debounced query controller where only the latest `requestId` is
 * allowed to publish results (`REQ-ORCH-006`, `REQ-UI-007`).
 */
export function createQueryController(options: QueryControllerOptions) {
  const debounceMs = options.debounceMs ?? 250;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let latestRequestId = 0;
  let disposed = false;

  return {
    search(filter: CityQueryFilter): void {
      if (disposed) return;
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = null;
        if (disposed) return;
        latestRequestId += 1;
        const reqId = latestRequestId;
        void options.transport
          .postQuery({ type: "query", requestId: reqId, filter })
          .then((res) => {
            if (disposed || res.type !== "queryResult") return;
            // Latest request wins: drop any stale out-of-order response
            if (res.requestId !== latestRequestId) return;
            options.onResults(res.results);
          });
      }, debounceMs);
    },

    dispose(): void {
      disposed = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
