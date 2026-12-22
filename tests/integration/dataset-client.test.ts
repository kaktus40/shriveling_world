/**
 * Integration tests for dataset client transports, progress callbacks,
 * transferable buffer collection, disposal, and pending-request timeout.
 */
import { describe, expect, it } from "vitest";
import type { DatasetFileInput } from "../../src/core/data/dataset-files";
import {
  createBrowserDatasetTransport,
  createDatasetWorkerClient,
  createInProcessTransport,
} from "../../src/workers/dataset-client";
import {
  collectDatasetTransferables,
  createDatasetWorkerHandler,
  type DatasetWorkerHandler,
  type DatasetWorkerMessage,
  type DatasetWorkerResponse,
} from "../../src/workers/dataset-worker";

const FILES: DatasetFileInput[] = [
  {
    name: "cities_v02.csv",
    text: "cityCode,cityName,latitude,longitude\n19031,Brive,45.14,1.52\n19275,Ussel,45.55,2.30\n",
  },
  {
    name: "transport_modes_v01.csv",
    text: "name,code,terrestrial\nRoad,7,1\nPlane,3,0\n",
  },
  {
    name: "transport_mode_speed_v01.csv",
    text: "year,transportModeCode,speedKPH\n1920,7,40\n1920,3,200\n",
  },
  {
    name: "transport_network_v01.csv",
    text: "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1996,,19031,19275,7\n",
  },
  {
    name: "population_v01.csv",
    text: "cityCode,population,year\n19031,10,2010\n19275,20,2010\n",
  },
];

class FakeWorker {
  private readonly listeners = new Set<
    (event: MessageEvent<DatasetWorkerResponse>) => void
  >();
  readonly posted: DatasetWorkerMessage[] = [];
  terminated = false;

  constructor(
    private readonly handler: DatasetWorkerHandler,
    private readonly autoRespond = true,
  ) {}

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
  ): void {
    if (type === "message") {
      this.listeners.add(
        listener as unknown as (
          event: MessageEvent<DatasetWorkerResponse>,
        ) => void,
      );
    }
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
  ): void {
    if (type === "message") {
      this.listeners.delete(
        listener as unknown as (
          event: MessageEvent<DatasetWorkerResponse>,
        ) => void,
      );
    }
  }

  postMessage(message: DatasetWorkerMessage): void {
    this.posted.push(message);
    if (!this.autoRespond) return;
    const emit = (response: DatasetWorkerResponse) => {
      for (const listener of [...this.listeners]) {
        listener({
          data: response,
        } as MessageEvent<DatasetWorkerResponse>);
      }
    };
    const response = this.handler.handle(message, emit);
    emit(response);
  }

  terminate(): void {
    this.terminated = true;
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}

describe("L7 dataset client transports", () => {
  it("T-REQ-DATA-010-I03 works over a browser-style Worker transport and reports ordered progress", async () => {
    const handler = createDatasetWorkerHandler();
    const worker = new FakeWorker(handler);
    const client = createDatasetWorkerClient(
      createBrowserDatasetTransport(worker as unknown as Worker),
    );
    const validatePhases: string[] = [];
    const preparePhases: string[] = [];
    const requestId = await client.validate(FILES, {
      onProgress: (phase) => validatePhases.push(phase),
    });
    expect(validatePhases).toEqual(["classify", "parse", "validate"]);
    const result = await client.prepare(requestId, {
      onProgress: (phase) => preparePhases.push(phase),
    });
    expect(preparePhases).toEqual(["prepare", "enrichment"]);
    expect(result.prepared.cities.count).toBe(2);
    expect(result.enrichment.tables.length).toBe(1);
    expect(worker.posted.map((message) => message.type)).toEqual([
      "validate",
      "prepare",
    ]);
    client.dispose();
    expect(worker.terminated).toBe(true);
    expect(worker.listenerCount).toBe(0);
  });

  it("T-REQ-DATA-010-I04 rejects pending requests on dispose and becomes inert", async () => {
    const handler = createDatasetWorkerHandler();
    const worker = new FakeWorker(handler, false);
    const client = createDatasetWorkerClient(
      createBrowserDatasetTransport(worker as unknown as Worker),
    );
    const pending = client.validate(FILES);
    client.dispose();
    client.dispose();
    await expect(pending).rejects.toMatchObject({ code: "RUNTIME_FAILURE" });
    await expect(client.validate(FILES)).rejects.toMatchObject({
      code: "RUNTIME_FAILURE",
    });
    client.discard(1);
    expect(worker.posted.length).toBe(1);
    handler.dispose();
  });

  it("T-REQ-DATA-011-I03 collects unique transferable ArrayBuffers for prepared responses", () => {
    const handler = createDatasetWorkerHandler();
    const validated = handler.handle({
      type: "validate",
      requestId: 1,
      files: FILES,
    });
    expect(validated.type).toBe("validated");
    expect(collectDatasetTransferables(validated)).toEqual([]);
    const prepared = handler.handle({ type: "prepare", requestId: 1 });
    expect(prepared.type).toBe("prepared");
    const buffers = collectDatasetTransferables(prepared);
    expect(buffers.length).toBeGreaterThan(10);
    expect(new Set(buffers).size).toBe(buffers.length);
    for (const buffer of buffers) {
      expect(buffer).toBeInstanceOf(ArrayBuffer);
    }
    handler.dispose();
  });

  it("T-REQ-DATA-010-I05 releases pending validated requests after the inactivity timeout", async () => {
    const handler = createDatasetWorkerHandler({ pendingTimeoutMs: 5 });
    const client = createDatasetWorkerClient(createInProcessTransport(handler));
    const requestId = await client.validate(FILES);
    expect(handler.pendingCount()).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(handler.pendingCount()).toBe(0);
    await expect(client.prepare(requestId)).rejects.toMatchObject({
      code: "DATASET_INVALID",
    });
    client.dispose();
    handler.dispose();
  });

  it("T-REQ-DATA-010-I06 releases a pending request immediately on discard", async () => {
    const handler = createDatasetWorkerHandler();
    const client = createDatasetWorkerClient(createInProcessTransport(handler));
    const requestId = await client.validate(FILES);
    expect(handler.pendingCount()).toBe(1);
    client.discard(requestId);
    expect(handler.pendingCount()).toBe(0);
    await expect(client.prepare(requestId)).rejects.toMatchObject({
      code: "DATASET_INVALID",
    });
    client.dispose();
    handler.dispose();
  });
});
