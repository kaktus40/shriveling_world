/**
 * Test-only browser smoke hook for dataset loading E2E checks.
 * Installs `window.__SHRIVELING_SMOKE__` only when the build enables
 * `VITE_ENABLE_SMOKE_HOOK`; it wires a real module Worker through the same
 * client/controller path used by the application.
 */
import {
  createDatasetController,
  type DatasetLoadPhase,
  type PreparedDataset,
} from "../core/data/dataset-controller";
import type { DatasetFileInput } from "../core/data/dataset-files";
import { DataError } from "../core/data/errors";
import {
  createBrowserDatasetTransport,
  createDatasetWorkerClient,
} from "./dataset-client";

/** Compact published dataset summary returned to the E2E test. */
export interface DatasetSmokePublished {
  readonly cityCount: number;
  readonly firstCityCode: number;
  readonly modeCount: number;
  readonly edgeCount: number;
  readonly lastYear: number;
  readonly enrichmentTableCount: number;
}

/** Structured smoke result for valid/invalid/failing loads. */
export interface DatasetSmokeResult {
  readonly ok: boolean;
  readonly state: string;
  readonly phases: readonly DatasetLoadPhase[];
  readonly published: DatasetSmokePublished | null;
  readonly error?: {
    readonly code: string;
    readonly message: string;
    readonly diagnostics: readonly unknown[];
  };
}

/** Test-only global hook surface. */
export interface DatasetSmokeHook {
  load(files: readonly DatasetFileInput[]): Promise<DatasetSmokeResult>;
  dispose(): void;
}

declare global {
  interface Window {
    __SHRIVELING_SMOKE__?: DatasetSmokeHook;
  }
}

function summarize(
  dataset: PreparedDataset | null,
): DatasetSmokePublished | null {
  if (!dataset) return null;
  return {
    cityCount: dataset.prepared.cities.count,
    firstCityCode: dataset.prepared.cities.cityCode[0] ?? -1,
    modeCount: dataset.prepared.modes.count,
    edgeCount: dataset.prepared.network.count,
    lastYear: dataset.prepared.lastYear,
    enrichmentTableCount: dataset.enrichment.tables.length,
  };
}

/**
 * Installs the dataset smoke hook on `window` and returns it.
 * @returns Hook exposing one async load method backed by the browser Worker.
 */
export function installDatasetSmokeHook(): DatasetSmokeHook {
  const worker = new Worker(new URL("./dataset.worker.ts", import.meta.url), {
    type: "module",
  });
  const client = createDatasetWorkerClient(
    createBrowserDatasetTransport(worker),
  );
  const controller = createDatasetController({ worker: client });
  const hook: DatasetSmokeHook = {
    async load(files) {
      const phases: DatasetLoadPhase[] = [];
      try {
        await controller.replaceDataset(files, {
          onProgress: (phase) => phases.push(phase),
        });
        return {
          ok: true,
          state: controller.state,
          phases,
          published: summarize(controller.published),
        };
      } catch (error) {
        const dataError = error instanceof DataError ? error : null;
        const diagnostics =
          (
            dataError?.details as
              | { diagnostics?: readonly unknown[] }
              | undefined
          )?.diagnostics ?? [];
        return {
          ok: false,
          state: controller.state,
          phases,
          published: summarize(controller.published),
          error: {
            code: dataError?.code ?? "RUNTIME_FAILURE",
            message: error instanceof Error ? error.message : String(error),
            diagnostics,
          },
        };
      }
    },
    dispose() {
      controller.dispose();
      client.dispose();
    },
  };
  window.__SHRIVELING_SMOKE__ = hook;
  return hook;
}
