/**
 * @module src/workers/dataset.worker
 * Browser module Web Worker entry point forwarding messages to `createDatasetWorkerHandler`.
 */

import {
  createDatasetWorkerHandler,
  type DatasetWorkerRequest,
} from "./dataset-worker.js";

const handler = createDatasetWorkerHandler({
  postMessage: (msg, transfer) => {
    if (transfer && transfer.length > 0) {
      self.postMessage(msg, { transfer });
    } else {
      self.postMessage(msg);
    }
  },
});

self.onmessage = async (event: MessageEvent<DatasetWorkerRequest>) => {
  const response = await handler.handleMessage(event.data);
  if (response.type === "prepared") {
    self.postMessage(response, {
      transfer: [...response.transferables],
    });
  } else {
    self.postMessage(response);
  }
};
