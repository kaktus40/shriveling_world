/**
 * @module tests/integration/dataset-client.test
 * RED/GREEN tests for REQ-DATA-008, REQ-DATA-009, REQ-DATA-010:
 * dataset replacement lifecycle, keeping previous scene until structural validation,
 * clearing before prepare, explicit error state, and non-cancellability.
 */

import { describe, expect, it, vi } from "vitest";
import {
  createDatasetController,
  createInMemoryDatasetClient,
} from "../../src/workers/dataset-client.js";
import { createDatasetWorkerHandler } from "../../src/workers/dataset-worker.js";

function makeValidSource(cityCode = 10) {
  return {
    csvFiles: [
      {
        name: "cities.csv",
        content: `cityCode,cityName,latitude,longitude\n${cityCode},CityA,48.85,2.35\n`,
      },
      {
        name: "modes.csv",
        content: "name,code,terrestrial\nRoad,1,1\n",
      },
      {
        name: "speeds.csv",
        content: "year,transportModeCode,speedKPH\n1950,1,40\n",
      },
      {
        name: "network.csv",
        content: `eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,${cityCode},${cityCode},1\n`,
      },
    ],
  };
}

describe("REQ-DATA-008, REQ-DATA-009, REQ-DATA-010: DatasetController lifecycle", () => {
  it("keeps previous dataset visible during validation, clears scene, then atomically publishes replacement", async () => {
    const timeline: string[] = [];
    const client = createInMemoryDatasetClient((post) =>
      createDatasetWorkerHandler({ postMessage: post }),
    );
    const controller = createDatasetController({
      client,
      onClearScene: () => timeline.push("clear-scene"),
      onPublish: (res) => timeline.push(`publish:${res.prepared.cityCodes[0]}`),
    });

    await controller.loadDataset(makeValidSource(10));
    expect(controller.getState().status).toBe("ready");
    expect(controller.getState().published?.prepared.cityCodes[0]).toBe(10);

    await controller.replaceDataset(makeValidSource(20));
    expect(controller.getState().published?.prepared.cityCodes[0]).toBe(20);
    expect(timeline).toEqual([
      "clear-scene",
      "publish:10",
      "clear-scene",
      "publish:20",
    ]);
  });

  it("keeps previous scene on structural validation failure, and leaves no partial scene on post-validation prepare failure", async () => {
    const client = createInMemoryDatasetClient((post) =>
      createDatasetWorkerHandler({ postMessage: post }),
    );
    const onClearScene = vi.fn();
    const controller = createDatasetController({ client, onClearScene });

    await controller.loadDataset(makeValidSource(10));
    expect(onClearScene).toHaveBeenCalledTimes(1);

    // Structural validation failure -> previous dataset remains published
    await expect(
      controller.replaceDataset({
        csvFiles: [{ name: "bad.csv", content: "foo,bar\n1,2\n" }],
      }),
    ).rejects.toMatchObject({ code: "DATASET_INVALID" });

    expect(controller.getState().published?.prepared.cityCodes[0]).toBe(10);
    expect(onClearScene).toHaveBeenCalledTimes(1);

    // Post-validation prepare failure -> old scene cleared, no partial new scene
    const failingClient = {
      validate: async () => ({ phase: "validated" as const }),
      prepare: async () => {
        throw {
          code: "DATASET_INVALID" as const,
          message: "Prepare exploded",
          fatal: true,
          phase: "prepare",
        };
      },
      discard: async () => {},
      dispose: () => {},
    };
    const controller2 = createDatasetController({
      client: failingClient,
      onClearScene,
    });
    await expect(
      controller2.loadDataset(makeValidSource(30)),
    ).rejects.toMatchObject({
      code: "DATASET_INVALID",
      phase: "prepare",
    });
    expect(controller2.getState().status).toBe("error");
    expect(controller2.getState().published).toBeNull();
  });

  it("rejects concurrent load/replace requests with RUNTIME_FAILURE (non-cancellable)", async () => {
    let resolveValidate: () => void = () => {};
    const slowClient = {
      validate: () =>
        new Promise<{ phase: "validated" }>((resolve) => {
          resolveValidate = () => resolve({ phase: "validated" });
        }),
      prepare: async () => ({
        prepared: {} as never,
        enrichmentIndex: { tables: [] },
      }),
      discard: async () => {},
      dispose: () => {},
    };

    const controller = createDatasetController({ client: slowClient });
    expect("cancel" in controller).toBe(false);

    const first = controller.loadDataset(makeValidSource(10));
    await expect(
      controller.loadDataset(makeValidSource(20)),
    ).rejects.toMatchObject({
      code: "RUNTIME_FAILURE",
    });

    resolveValidate();
    await first;
  });
});
