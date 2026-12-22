/**
 * L7 TDD integration tests for the dataset worker boundary and dataset
 * replacement controller. Verifies parse/validate/prepare phases, explicit
 * diagnostics, replacement ordering (clear old scene only after structural
 * validation), post-validation preparation failure without partial publish,
 * raw CSV release, and non-cancellable loading.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createDatasetController,
  type DatasetLoadPhase,
  type DatasetPreparationPort,
  type DatasetScenePort,
  type PreparedDataset,
} from "../../src/core/data/dataset-controller";
import type { DatasetFileInput } from "../../src/core/data/dataset-files";
import { DataError } from "../../src/core/data/errors";
import { retainedRawCsvBytes } from "../../src/core/data/prepared-data";
import {
  createDatasetWorkerClient,
  createInProcessTransport,
} from "../../src/workers/dataset-client";
import {
  createDatasetWorkerHandler,
  type DatasetWorkerHandler,
} from "../../src/workers/dataset-worker";

function bundle(cityA: number, cityB: number): DatasetFileInput[] {
  return [
    {
      name: "cities_v02.csv",
      text:
        "cityCode,cityName,latitude,longitude\n" +
        `${cityB},City ${cityB},45.55,2.30\n` +
        `${cityA},City ${cityA},45.14,1.52\n`,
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
      text:
        "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n" +
        `1996,,${cityA},${cityB},7\n`,
    },
  ];
}

const DATASET_A = bundle(19031, 19275);
const DATASET_B = bundle(29001, 29002);
const DATASET_PREP_FAILURE = DATASET_A.map((file) =>
  file.name.startsWith("transport_modes")
    ? {
        name: file.name,
        text: "name,code,terrestrial\nRoad,7,1\nRoadDuplicate,7,1\nPlane,3,0\n",
      }
    : file,
);
const DATASET_MISSING_COLUMN = DATASET_A.map((file) =>
  file.name.startsWith("cities")
    ? {
        name: file.name,
        text: "cityCode,cityName,latitude\n19031,Brive,45.14\n",
      }
    : file,
);

const REAL_19: DatasetFileInput[] = [
  {
    name: "cities_v02.csv",
    text: readFileSync("datasets/19/cities_v02.csv", "utf8") as string,
  },
  {
    name: "transport_modes_v01.csv",
    text: readFileSync("datasets/19/transport_modes_v01.csv", "utf8") as string,
  },
  {
    name: "transport_mode_speed_v01.csv",
    text: readFileSync(
      "datasets/19/transport_mode_speed_v01.csv",
      "utf8",
    ) as string,
  },
  {
    name: "transport_network_v01.csv",
    text: readFileSync(
      "datasets/19/transport_network_v01.csv",
      "utf8",
    ) as string,
  },
  {
    name: "population_v01.csv",
    text: readFileSync("datasets/19/population_v01.csv", "utf8") as string,
  },
];

interface Setup {
  handler: DatasetWorkerHandler;
  client: ReturnType<typeof createDatasetWorkerClient>;
  controller: ReturnType<typeof createDatasetController>;
  scene: DatasetScenePort & { dataset: PreparedDataset | null };
  events: string[];
  pauseNextValidate: () => void;
  releaseValidate: () => void;
  hasPausedValidate: () => boolean;
}

function setup(onProgress?: (phase: DatasetLoadPhase) => void): Setup {
  const events: string[] = [];
  const scene: DatasetScenePort & { dataset: PreparedDataset | null } = {
    dataset: null,
    clearDatasetResources() {
      events.push("clear");
      scene.dataset = null;
    },
    publishDataset(dataset: PreparedDataset) {
      events.push("publish");
      scene.dataset = dataset;
    },
  };
  const handler = createDatasetWorkerHandler();
  const realClient = createDatasetWorkerClient(
    createInProcessTransport(handler),
  );
  let shouldPause = false;
  let release: (() => void) | undefined;
  const worker: DatasetPreparationPort = {
    validate(files, options) {
      if (!shouldPause) return realClient.validate(files, options);
      shouldPause = false;
      return new Promise<number>((resolve, reject) => {
        release = () => {
          realClient.validate(files, options).then(resolve, reject);
        };
      });
    },
    prepare(requestId, options) {
      return realClient.prepare(requestId, options);
    },
    discard(requestId) {
      realClient.discard(requestId);
    },
    dispose() {
      realClient.dispose();
    },
  };
  const controller = createDatasetController({
    worker,
    scene,
    ...(onProgress === undefined ? {} : { onProgress }),
  });
  return {
    handler,
    client: realClient,
    controller,
    scene,
    events,
    pauseNextValidate() {
      shouldPause = true;
    },
    releaseValidate() {
      const run = release;
      release = undefined;
      run?.();
    },
    hasPausedValidate() {
      return release !== undefined;
    },
  };
}

describe("L7 dataset worker pipeline", () => {
  it("T-REQ-DATA-006-I02 validates and prepares the real 19-city bundle through the worker client and releases raw CSV", async () => {
    const handler = createDatasetWorkerHandler();
    const client = createDatasetWorkerClient(createInProcessTransport(handler));
    const requestId = await client.validate(REAL_19);
    expect(handler.pendingCount()).toBe(1);
    const result = await client.prepare(requestId);
    expect(handler.pendingCount()).toBe(0);
    expect(result.prepared.cities.count).toBeGreaterThan(0);
    expect(result.prepared.lastYear).toBe(2020);
    expect(result.enrichment.tables.map((table) => table.fileName)).toEqual([
      "population_v01.csv",
    ]);
    expect(result.prepared.debug).toBeUndefined();
    expect(retainedRawCsvBytes(result.prepared)).toBe(0);
    client.dispose();
    handler.dispose();
  });

  it("T-REQ-DATA-006-I03 emits ordered progress phases across validate and prepare", async () => {
    const phases: string[] = [];
    const ctx = setup((phase) => phases.push(phase));
    await ctx.controller.loadDataset(REAL_19);
    expect(phases).toEqual([
      "classify",
      "parse",
      "validate",
      "prepare",
      "enrichment",
    ]);
    ctx.controller.dispose();
  });

  it("T-REQ-DATA-011-I02 retains raw CSV only in explicit debug retention mode across the worker boundary", async () => {
    const handler = createDatasetWorkerHandler();
    const client = createDatasetWorkerClient(createInProcessTransport(handler));
    const requestId = await client.validate(REAL_19, { retainRawCsv: true });
    const result = await client.prepare(requestId);
    expect(result.prepared.debug?.rawCsvTables.length).toBe(5);
    expect(retainedRawCsvBytes(result.prepared)).toBeGreaterThan(0);
    expect(handler.pendingCount()).toBe(0);
    client.dispose();
    handler.dispose();
  });

  it("surfaces explicit classification and validation errors with source diagnostics", async () => {
    const handler = createDatasetWorkerHandler();
    const client = createDatasetWorkerClient(createInProcessTransport(handler));
    await expect(
      client.validate([{ name: "cities_v02.csv", text: "cityCode\n1\n" }]),
    ).rejects.toMatchObject({
      code: "DATASET_INVALID",
      fatal: true,
    });
    try {
      await client.validate(DATASET_MISSING_COLUMN);
      throw new Error("Expected validation error");
    } catch (error) {
      expect(error).toBeInstanceOf(DataError);
      const dataError = error as DataError;
      expect(dataError.code).toBe("DATASET_INVALID");
      const diagnostics = (
        dataError.details as {
          diagnostics?: {
            file: string;
            line: number;
            column: number;
            value: string;
          }[];
        }
      ).diagnostics;
      expect(diagnostics?.length).toBeGreaterThan(0);
      expect(diagnostics?.[0]).toMatchObject({
        file: "cities_v02.csv",
        line: 1,
      });
      expect(diagnostics?.[0]?.column).toBeGreaterThan(0);
      expect(typeof diagnostics?.[0]?.value).toBe("string");
    }
    await expect(client.prepare(999)).rejects.toMatchObject({
      code: "DATASET_INVALID",
    });
    expect(handler.pendingCount()).toBe(0);
    client.dispose();
    handler.dispose();
  });
});

describe("REQ-DATA-008 dataset replacement ordering", () => {
  it("T-REQ-DATA-008-I01 keeps the previous dataset during validation, then clears old scene before preparing and publishing the new one", async () => {
    const ctx = setup();
    await ctx.controller.loadDataset(DATASET_A);
    expect(ctx.controller.state).toBe("ready");
    const first = ctx.controller.published;
    expect(first?.prepared.cities.count).toBe(2);
    expect(ctx.scene.dataset).toBe(first);
    expect(ctx.events).toEqual(["clear", "publish"]);

    ctx.pauseNextValidate();
    const replacing = ctx.controller.replaceDataset(DATASET_B);
    expect(ctx.hasPausedValidate()).toBe(true);
    expect(ctx.controller.state).toBe("loading");
    expect(ctx.controller.published).toBe(first);
    expect(ctx.scene.dataset).toBe(first);
    expect(ctx.events).toEqual(["clear", "publish"]);

    ctx.releaseValidate();
    await replacing;
    expect(ctx.controller.state).toBe("ready");
    const second = ctx.controller.published;
    expect(second).not.toBe(first);
    expect(second?.prepared.cities.count).toBe(2);
    expect(Array.from(second?.prepared.cities.cityCode ?? [])).toEqual([
      29001, 29002,
    ]);
    expect(ctx.scene.dataset).toBe(second);
    expect(ctx.events).toEqual(["clear", "publish", "clear", "publish"]);
    ctx.controller.dispose();
  });
});

describe("REQ-DATA-009 failure handling without partial publication", () => {
  it("T-REQ-DATA-009-I01 keeps the previous dataset and scene on structural validation failure", async () => {
    const ctx = setup();
    await ctx.controller.loadDataset(DATASET_A);
    const first = ctx.controller.published;
    await expect(
      ctx.controller.replaceDataset(DATASET_MISSING_COLUMN),
    ).rejects.toMatchObject({ code: "DATASET_INVALID" });
    expect(ctx.controller.state).toBe("error");
    expect(ctx.controller.lastError?.code).toBe("DATASET_INVALID");
    const diagnostics = (
      ctx.controller.lastError?.details as {
        diagnostics?: readonly unknown[];
      }
    )?.diagnostics;
    expect(diagnostics?.length).toBeGreaterThan(0);
    expect(ctx.controller.published).toBe(first);
    expect(ctx.scene.dataset).toBe(first);
    expect(ctx.events).toEqual(["clear", "publish"]);
    ctx.controller.dispose();
  });

  it("T-REQ-DATA-009-I02 clears old resources after validation and publishes no partial scene when preparation fails", async () => {
    const ctx = setup();
    await ctx.controller.loadDataset(DATASET_A);
    await expect(
      ctx.controller.replaceDataset(DATASET_PREP_FAILURE),
    ).rejects.toMatchObject({ code: "DATASET_INVALID" });
    expect(ctx.controller.state).toBe("error");
    expect(ctx.controller.lastError?.code).toBe("DATASET_INVALID");
    expect(
      (ctx.controller.lastError?.details as { phase?: string })?.phase,
    ).toBe("prepare");
    expect(ctx.controller.published).toBeNull();
    expect(ctx.scene.dataset).toBeNull();
    expect(ctx.events).toEqual(["clear", "publish", "clear"]);
    expect(ctx.handler.pendingCount()).toBe(0);
    // A later valid load succeeds from the error state.
    await ctx.controller.loadDataset(DATASET_B);
    expect(ctx.controller.state).toBe("ready");
    expect(ctx.controller.lastError).toBeNull();
    expect(ctx.scene.dataset).toBe(ctx.controller.published);
    ctx.controller.dispose();
  });

  it("T-REQ-DATA-009-I03 leaves no partial dataset when scene cleanup fails and discards the pending worker request", async () => {
    const handler = createDatasetWorkerHandler();
    const client = createDatasetWorkerClient(createInProcessTransport(handler));
    const controller = createDatasetController({
      worker: client,
      scene: {
        clearDatasetResources() {
          throw new Error("scene cleanup failed");
        },
      },
    });
    await expect(controller.loadDataset(DATASET_A)).rejects.toMatchObject({
      code: "RUNTIME_FAILURE",
    });
    expect(controller.state).toBe("error");
    expect(controller.published).toBeNull();
    expect(handler.pendingCount()).toBe(0);
    controller.dispose();
    handler.dispose();
  });

  it("T-REQ-DATA-009-I04 records scene cleanup failure during dispose without throwing", async () => {
    const handler = createDatasetWorkerHandler();
    const client = createDatasetWorkerClient(createInProcessTransport(handler));
    let clears = 0;
    const controller = createDatasetController({
      worker: client,
      scene: {
        clearDatasetResources() {
          clears += 1;
          if (clears > 1) throw new Error("dispose clear failed");
        },
      },
    });
    await controller.loadDataset(DATASET_A);
    expect(controller.state).toBe("ready");
    expect(() => controller.dispose()).not.toThrow();
    expect(controller.state).toBe("disposed");
    expect(controller.published).toBeNull();
    expect(controller.lastError?.code).toBe("RUNTIME_FAILURE");
    handler.dispose();
  });
});

describe("REQ-DATA-010 non-cancellable dataset loading", () => {
  it("T-REQ-DATA-010-U01 exposes no cancel API and rejects concurrent loads with an explicit error", async () => {
    const ctx = setup();
    expect("cancel" in ctx.controller).toBe(false);
    expect("cancel" in ctx.client).toBe(false);
    ctx.pauseNextValidate();
    const first = ctx.controller.loadDataset(DATASET_A);
    expect(ctx.controller.state).toBe("loading");
    await expect(ctx.controller.loadDataset(DATASET_B)).rejects.toMatchObject({
      code: "RUNTIME_FAILURE",
    });
    expect(ctx.controller.state).toBe("loading");
    ctx.releaseValidate();
    await first;
    expect(ctx.controller.state).toBe("ready");
    expect(ctx.scene.dataset).toBe(ctx.controller.published);
    ctx.controller.dispose();
    expect(ctx.controller.state).toBe("disposed");
    expect(ctx.controller.published).toBeNull();
    expect(ctx.scene.dataset).toBeNull();
  });

  it("T-REQ-DATA-010-U02 disposes cleanly during in-flight validation and rejects later loads", async () => {
    const ctx = setup();
    ctx.pauseNextValidate();
    const inFlight = ctx.controller.loadDataset(DATASET_A);
    expect(ctx.controller.state).toBe("loading");
    ctx.controller.dispose();
    expect(ctx.controller.state).toBe("disposed");
    ctx.releaseValidate();
    await expect(inFlight).rejects.toMatchObject({ code: "RUNTIME_FAILURE" });
    expect(ctx.controller.state).toBe("disposed");
    expect(ctx.controller.published).toBeNull();
    expect(ctx.scene.dataset).toBeNull();
    await expect(ctx.controller.loadDataset(DATASET_A)).rejects.toMatchObject({
      code: "RUNTIME_FAILURE",
    });
  });
});
