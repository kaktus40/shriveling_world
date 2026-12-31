/**
 * @module src/workers/query-worker
 * Worker message handler for `query-index-runtime` (`L22-QUERY`, `REQ-GEN-023`, `REQ-ORCH-006`).
 */

import {
  buildQueryIndexRuntime,
  type CityInspectionView,
  type CityQueryFilter,
  type CityQueryResultItem,
  type QueryIndexInput,
  type QueryIndexRuntime,
} from "../compute/generators/query-index-runtime/generator.js";

export type { CityQueryResultItem };

/** Request union accepted by `createQueryWorkerHandler`. */
export type QueryWorkerRequest =
  | { readonly type: "index"; readonly payload: QueryIndexInput }
  | {
      readonly type: "query";
      readonly requestId: number;
      readonly filter: CityQueryFilter;
    }
  | {
      readonly type: "inspect";
      readonly requestId: number;
      readonly cityCode: number;
      readonly year: number;
    };

/** Response union emitted by `createQueryWorkerHandler`. */
export type QueryWorkerResponse =
  | { readonly type: "indexed"; readonly cityCount: number }
  | {
      readonly type: "queryResult";
      readonly requestId: number;
      readonly results: readonly CityQueryResultItem[];
    }
  | {
      readonly type: "inspectResult";
      readonly requestId: number;
      readonly view: CityInspectionView | null;
    };

/**
 * Creates a deterministic query worker message handler.
 */
export function createQueryWorkerHandler() {
  let runtime: QueryIndexRuntime | null = null;

  return {
    handleMessage(msg: QueryWorkerRequest): QueryWorkerResponse {
      if (msg.type === "index") {
        runtime = buildQueryIndexRuntime(msg.payload);
        return { type: "indexed", cityCount: msg.payload.cityCodes.length };
      }
      if (msg.type === "query") {
        const results = runtime ? runtime.search(msg.filter) : [];
        return { type: "queryResult", requestId: msg.requestId, results };
      }
      const view = runtime ? runtime.inspectCity(msg.cityCode, msg.year) : null;
      return { type: "inspectResult", requestId: msg.requestId, view };
    },
  };
}
