/**
 * Browser module Worker entry for dataset parsing/validation/preparation.
 * Bridges the `postMessage` channel to the framework-independent handler and
 * transfers prepared typed-array buffers to avoid a structured-clone copy.
 */
import {
  collectDatasetTransferables,
  createDatasetWorkerHandler,
  type DatasetWorkerMessage,
} from "./dataset-worker";

const handler = createDatasetWorkerHandler();
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<DatasetWorkerMessage>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = (event) => {
  const response = handler.handle(event.data, (progress) => {
    scope.postMessage(progress);
  });
  scope.postMessage(response, collectDatasetTransferables(response));
};
