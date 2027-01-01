/**
 * @module src/workers/query.worker
 * Browser module Worker entry point for asynchronous city search and inspection
 * (`L22-QUERY`, `REQ-ORCH-006`, `REQ-UI-007`).
 */

import {
  createQueryWorkerHandler,
  type QueryWorkerRequest,
} from "./query-worker.js";

const handler = createQueryWorkerHandler();

self.addEventListener("message", (event: MessageEvent<QueryWorkerRequest>) => {
  const response = handler.handleMessage(event.data);
  self.postMessage(response);
});
