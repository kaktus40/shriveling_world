/**
 * @module src/ui/app-dataset-loader
 * Worker-backed dataset loading, manifest fetching, and query indexing for `src/App.vue`.
 */

import type { Ref } from "vue";
import type {
  ComputeProfile,
  CoreError,
  CsvSourceInput,
  DagSnapshot,
} from "../contracts/index.js";
import { createBrowserShrivelingCore } from "../core/orchestrator/browser-core.js";
import {
  createBrowserWorkerDatasetClient,
  createDatasetController,
  type DatasetWorkerClient,
} from "../workers/dataset-client.js";
import { createQueryController } from "../workers/query-client.js";
import type {
  CityQueryResultItem,
  QueryWorkerResponse,
} from "../workers/query-worker.js";
import type { LoadedSummaryMeta } from "./app-export-actions.js";
import type { CsvDiagnosticItem, createUiShellStore } from "./shell-state.js";
import {
  createViewportRuntime,
  type ViewportRuntime,
} from "./viewport-runtime.js";

export interface AppDatasetLoaderContext {
  store: ReturnType<typeof createUiShellStore>;
  viewportRef: Ref<HTMLCanvasElement | null>;
  availableDatasets: Ref<string[]>;
  filesByDataset: Ref<Record<string, string[]>>;
  loadedSummary: Ref<LoadedSummaryMeta | null>;
  queryText: Ref<string>;
  queryResults: Ref<readonly CityQueryResultItem[]>;
  datasetVersion: Ref<number>;
  crossSectionCityA: Ref<{ cityIndex: number; cityName: string } | null>;
  crossSectionCityB: Ref<{ cityIndex: number; cityName: string } | null>;
  stopYearPlay: () => void;
  getViewportRuntime: () => ViewportRuntime | null;
  setViewportRuntime: (rt: ViewportRuntime) => void;
}

export function createAppDatasetLoader(ctx: AppDatasetLoaderContext) {
  let datasetWorker: Worker | null = null;
  let datasetClient: DatasetWorkerClient | null = null;
  let datasetController: ReturnType<typeof createDatasetController> | null =
    null;
  let queryWorker: Worker | null = null;
  let queryController: ReturnType<typeof createQueryController> | null = null;
  let manifestLoadPromise: Promise<void> | null = null;

  function ensureQueryWorker(): void {
    if (!queryWorker) {
      queryWorker = new Worker(
        new URL("../workers/query.worker.ts", import.meta.url),
        { type: "module" },
      );
      queryController = createQueryController({
        debounceMs: 250,
        transport: {
          postQuery(req) {
            return new Promise<QueryWorkerResponse>((resolve) => {
              const w = queryWorker;
              if (!w) return;
              const onMsg = (ev: MessageEvent<QueryWorkerResponse>) => {
                if (
                  ev.data.type === "queryResult" &&
                  ev.data.requestId === req.requestId
                ) {
                  w.removeEventListener("message", onMsg);
                  resolve(ev.data);
                }
              };
              w.addEventListener("message", onMsg);
              w.postMessage(req);
            });
          },
        },
        onResults(results) {
          ctx.queryResults.value = results;
        },
      });
    }
  }

  async function runDatasetLoad(
    datasetLabel: string,
    csvFiles: readonly CsvSourceInput[],
    geojson: unknown | null = null,
  ): Promise<void> {
    if (!datasetController) {
      datasetWorker = new Worker(
        new URL("../workers/dataset.worker.ts", import.meta.url),
        { type: "module" },
      );
      datasetClient = createBrowserWorkerDatasetClient(datasetWorker);
      datasetController = createDatasetController({
        client: datasetClient,
        onClearScene() {
          ctx.store.selectCity(null);
          ctx.queryResults.value = [];
          ctx.getViewportRuntime()?.clear();
        },
        onProgress(phase) {
          if (phase === "validate") ctx.store.setLoadPhase("validating");
          if (phase === "prepare") ctx.store.setLoadPhase("preparing");
        },
      });
    }

    ctx.store.setLoadPhase("validating");
    const hasPrevious = ctx.loadedSummary.value !== null;
    try {
      const bundle = hasPrevious
        ? await datasetController.replaceDataset({ csvFiles })
        : await datasetController.loadDataset({ csvFiles });

      const { prepared, enrichmentIndex } = bundle;
      const { firstYear, lastYear } = prepared.yearSpan;
      const cityCount = prepared.cityCodes.length;
      const edgeCount = prepared.edgeOriginIndexes.length;
      const neighborLimit = Math.min(Math.max(0, cityCount - 1), 100);
      ctx.loadedSummary.value = {
        datasetId: datasetLabel,
        cityCount,
        edgeCount,
        firstYear,
        lastYear,
      };
      ctx.store.setLimits({ firstYear, lastYear, neighborLimit });
      ctx.store.setLoadPhase("ready");

      ensureQueryWorker();
      queryWorker?.postMessage({
        type: "index",
        payload: {
          cityCodes: prepared.cityCodes,
          cityNames: prepared.cityNames,
          countryCodes: prepared.cityNames.map(() => ""),
          edgeCount,
          edgeSrcIndexes: prepared.edgeOriginIndexes,
          edgeDstIndexes: prepared.edgeDestIndexes,
          edgeYearBegin: prepared.edgeYearBegins,
          edgeYearEnd: prepared.edgeYearEnds,
          enrichmentIndex,
        },
      });
      queryController?.search({
        text: ctx.queryText.value,
        year: ctx.store.state.controls.year,
        limit: 50,
      });

      if (ctx.viewportRef.value) {
        let rt = ctx.getViewportRuntime();
        if (!rt) {
          rt = createViewportRuntime(
            ctx.viewportRef.value,
            ctx.store.state.selectedRenderer,
            ctx.store.state.selectedProfile,
          );
          ctx.setViewportRuntime(rt);
        } else {
          rt.setRenderer(ctx.store.state.selectedRenderer);
          rt.setProfile(ctx.store.state.selectedProfile);
        }
        const metrics = await rt.setDataset(prepared, geojson);
        ctx.datasetVersion.value += 1;
        if (ctx.loadedSummary.value) {
          ctx.loadedSummary.value = {
            ...ctx.loadedSummary.value,
            coneLengthMeters: metrics.coneLengthMeters,
            coneLengthRatio: metrics.coneLengthRatio,
          };
        }
        rt.renderControls(ctx.store.state.controls);
        if (
          prepared.validationWarnings &&
          prepared.validationWarnings.length > 0
        ) {
          ctx.store.setWarningDiagnostics(
            prepared.validationWarnings.map((d) => ({
              file: d.file ?? "dataset.csv",
              line: d.line,
              column: d.column,
              value:
                typeof d.value === "string" || typeof d.value === "number"
                  ? String(d.value)
                  : undefined,
              message: d.message,
              level: d.level,
            })),
          );
        }
      }
    } catch (caught) {
      const err = caught as Partial<CoreError> | undefined;
      const items: CsvDiagnosticItem[] =
        err?.diagnostics && err.diagnostics.length > 0
          ? err.diagnostics.map((d) => ({
              file: d.file ?? "dataset.csv",
              line: d.line,
              column: d.column,
              value:
                typeof d.value === "string" || typeof d.value === "number"
                  ? String(d.value)
                  : undefined,
              message: d.message,
            }))
          : [
              {
                file: "dataset",
                message: err?.message ?? "Dataset load failed",
              },
            ];
      ctx.store.setErrorDiagnostics(items);
    }
  }

  function loadDatasetsManifest(): Promise<void> {
    if (manifestLoadPromise) return manifestLoadPromise;
    manifestLoadPromise = (async () => {
      try {
        const base = import.meta.env.BASE_URL ?? "/";
        const res = await fetch(`${base}datasets/datasets.json`);
        if (res.ok) {
          const json = (await res.json()) as {
            datasets?: string[];
            filesByDataset?: Record<string, string[]>;
          };
          if (json.datasets && json.datasets.length > 0) {
            ctx.availableDatasets.value = json.datasets;
          }
          if (json.filesByDataset) {
            ctx.filesByDataset.value = json.filesByDataset;
          }
        }
      } catch {
        // Keep fallback dataset list if offline/test fixture
      }
    })();
    return manifestLoadPromise;
  }

  async function onLoadDataset(): Promise<void> {
    ctx.stopYearPlay();
    ctx.crossSectionCityA.value = null;
    ctx.crossSectionCityB.value = null;
    ctx.getViewportRuntime()?.setCrossSectionCities(null, null);
    await loadDatasetsManifest();
    const ds = ctx.store.state.selectedDatasetId;
    const fileNames = (ctx.filesByDataset.value[ds] ?? []).filter((f) =>
      f.toLowerCase().endsWith(".csv"),
    );
    if (fileNames.length === 0) {
      ctx.store.setErrorDiagnostics([
        { file: ds, message: "No CSV files found in dataset manifest" },
      ]);
      return;
    }

    const base = import.meta.env.BASE_URL ?? "/";
    const csvFiles: CsvSourceInput[] = [];
    for (const name of fileNames) {
      const url = `${base}datasets/raw/${encodeURIComponent(ds)}/${encodeURIComponent(name)}`;
      const res = await fetch(url);
      if (!res.ok) {
        ctx.store.setErrorDiagnostics([
          { file: name, message: `HTTP ${res.status} fetching ${url}` },
        ]);
        return;
      }
      csvFiles.push({ name, content: await res.text() });
    }

    let geojson: unknown | null = null;
    const geoName = (ctx.filesByDataset.value[ds] ?? []).find((f) =>
      f.toLowerCase().endsWith(".geojson"),
    );
    if (geoName) {
      const geoUrl = `${base}datasets/raw/${encodeURIComponent(ds)}/${encodeURIComponent(geoName)}`;
      const geoRes = await fetch(geoUrl);
      if (geoRes.ok) {
        geojson = await geoRes.json();
      }
    }

    await runDatasetLoad(ds, csvFiles, geojson);
  }

  async function onCsvFilesSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const fileList = input.files;
    if (!fileList || fileList.length === 0) return;
    const csvFiles: CsvSourceInput[] = [];
    let geojson: unknown | null = null;
    for (const file of Array.from(fileList)) {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".geojson")) {
        try {
          geojson = JSON.parse(text);
        } catch {
          // Ignore malformed optional geojson
        }
      } else {
        csvFiles.push({ name: file.name, content: text });
      }
    }
    await runDatasetLoad("custom-upload", csvFiles, geojson);
  }

  function searchQuery(text: string, year: number): void {
    queryController?.search({ text, year, limit: 50 });
  }

  function dispose(): void {
    queryController?.dispose();
    queryWorker?.terminate();
    datasetClient?.dispose();
    datasetWorker?.terminate();
  }

  return {
    loadDatasetsManifest,
    onLoadDataset,
    onCsvFilesSelected,
    searchQuery,
    dispose,
  };
}

/**
 * Checks `version.json` on deployed builds and reloads with `?v=<commit>` if stale.
 */
export async function checkLatestVersionAndReload(
  appCommit: string,
): Promise<void> {
  if (appCommit === "dev" || typeof window === "undefined") return;
  try {
    const base = import.meta.env.BASE_URL ?? "/";
    const res = await fetch(`${base}version.json?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
    const data = (await res.json()) as { commit?: string };
    if (
      data.commit &&
      data.commit !== "dev" &&
      data.commit !== appCommit &&
      sessionStorage.getItem("sw_reloaded_commit") !== data.commit
    ) {
      sessionStorage.setItem("sw_reloaded_commit", data.commit);
      const url = new URL(window.location.href);
      url.searchParams.set("v", data.commit);
      window.location.replace(url.toString());
    }
  } catch {
    // Ignore offline/dev check errors
  }
}

/** Fetches the initial DAG snapshot before any dataset is loaded. */
export async function fetchInitialDagSnapshot(
  profile: ComputeProfile,
): Promise<DagSnapshot | null> {
  try {
    const orch = await createBrowserShrivelingCore().createOrchestrator({
      profile,
      mode: "production",
      sceneContext: { renderer: "three", scene: null },
    });
    const snap = orch.getDagSnapshot?.() ?? null;
    await orch.dispose();
    return snap;
  } catch {
    return null;
  }
}
