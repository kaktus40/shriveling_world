<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref, watch } from "vue";
import type { CityQueryResultItem } from "./compute/generators/query-index-runtime/generator.js";
import type {
  ComputeProfile,
  CoreError,
  CsvSourceInput,
  CurveRenderMode,
  SceneRendererKind,
} from "./contracts/index.js";
import { PROJECTION_IDS } from "./geometry/projections.js";
import {
  type CsvDiagnosticItem,
  createUiShellStore,
  type ProjectionKind,
  VALID_CONE_SECTOR_COUNTS,
} from "./ui/shell-state.js";
import {
  createViewportRuntime,
  type ViewportRuntime,
} from "./ui/viewport-runtime.js";
import {
  createBrowserWorkerDatasetClient,
  createDatasetController,
} from "./workers/dataset-client.js";
import { createQueryController } from "./workers/query-client.js";
import type { QueryWorkerResponse } from "./workers/query-worker.js";

const store = createUiShellStore({}, (s) => reactive(s) as typeof s);
const ui = store.state;
const availableDatasets = ref<string[]>(["19", "19 reduced", "World"]);
const filesByDataset = ref<Record<string, string[]>>({});
const loadedSummary = ref<{
  datasetId: string;
  cityCount: number;
  edgeCount: number;
  firstYear: number;
  lastYear: number;
} | null>(null);
const queryText = ref("");
const queryResults = ref<readonly CityQueryResultItem[]>([]);
const viewportRef = ref<HTMLCanvasElement | null>(null);

let datasetWorker: Worker | null = null;
let datasetClient: ReturnType<typeof createBrowserWorkerDatasetClient> | null =
  null;
let datasetController: ReturnType<typeof createDatasetController> | null = null;
let queryWorker: Worker | null = null;
let queryController: ReturnType<typeof createQueryController> | null = null;
let viewportRuntime: ViewportRuntime | null = null;

function ensureQueryWorker() {
  if (!queryWorker) {
    queryWorker = new Worker(
      new URL("./workers/query.worker.ts", import.meta.url),
      { type: "module" },
    );
  }
  if (!queryController) {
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
        queryResults.value = results;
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
      new URL("./workers/dataset.worker.ts", import.meta.url),
      { type: "module" },
    );
    datasetClient = createBrowserWorkerDatasetClient(datasetWorker);
    datasetController = createDatasetController({
      client: datasetClient,
      onClearScene() {
        store.selectCity(null);
        queryResults.value = [];
        viewportRuntime?.clear();
      },
      onProgress(phase) {
        if (phase === "validate") store.setLoadPhase("validating");
        if (phase === "prepare") store.setLoadPhase("preparing");
      },
    });
  }

  store.setLoadPhase("validating");
  const hasPrevious = loadedSummary.value !== null;
  try {
    const bundle = hasPrevious
      ? await datasetController.replaceDataset({ csvFiles })
      : await datasetController.loadDataset({ csvFiles });

    const { prepared, enrichmentIndex } = bundle;
    const { firstYear, lastYear } = prepared.yearSpan;
    const cityCount = prepared.cityCodes.length;
    const edgeCount = prepared.edgeOriginIndexes.length;
    const neighborLimit = Math.min(Math.max(0, cityCount - 1), 100);
    loadedSummary.value = {
      datasetId: datasetLabel,
      cityCount,
      edgeCount,
      firstYear,
      lastYear,
    };
    store.setLimits({ firstYear, lastYear, neighborLimit });
    store.setLoadPhase("ready");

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
      text: queryText.value,
      year: ui.controls.year,
      limit: 50,
    });

    if (viewportRef.value) {
      if (!viewportRuntime) {
        viewportRuntime = createViewportRuntime(
          viewportRef.value,
          ui.selectedRenderer,
          ui.selectedProfile,
        );
      } else {
        viewportRuntime.setRenderer(ui.selectedRenderer);
        viewportRuntime.setProfile(ui.selectedProfile);
      }
      viewportRuntime.setDataset(prepared, geojson);
      viewportRuntime.renderControls(ui.controls);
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
    store.setErrorDiagnostics(items);
  }
}

let manifestLoadPromise: Promise<void> | null = null;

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
          availableDatasets.value = json.datasets;
        }
        if (json.filesByDataset) {
          filesByDataset.value = json.filesByDataset;
        }
      }
    } catch {
      // Keep fallback dataset list if offline/test fixture
    }
  })();
  return manifestLoadPromise;
}

async function onLoadDataset(): Promise<void> {
  await loadDatasetsManifest();
  const ds = ui.selectedDatasetId;
  const fileNames = (filesByDataset.value[ds] ?? []).filter((f) =>
    f.toLowerCase().endsWith(".csv"),
  );
  if (fileNames.length === 0) {
    store.setErrorDiagnostics([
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
      store.setErrorDiagnostics([
        { file: name, message: `HTTP ${res.status} fetching ${url}` },
      ]);
      return;
    }
    csvFiles.push({ name, content: await res.text() });
  }

  let geojson: unknown | null = null;
  const geoName = (filesByDataset.value[ds] ?? []).find((f) =>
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
  for (const file of Array.from(fileList)) {
    csvFiles.push({ name: file.name, content: await file.text() });
  }
  await runDatasetLoad("custom-upload", csvFiles);
}

function onQueryInput(value: string): void {
  queryText.value = value;
  queryController?.search({
    text: value,
    year: ui.controls.year,
    limit: 50,
  });
}

function onYearInput(year: number): void {
  store.updateControls({ year });
  if (loadedSummary.value) {
    queryController?.search({
      text: queryText.value,
      year,
      limit: 50,
    });
  }
}

function toggleLayer(
  key: keyof typeof ui.controls.visibility,
  checked: boolean,
): void {
  store.updateControls({
    visibility: {
      ...ui.controls.visibility,
      [key]: checked,
    },
  });
}

function onFocusCamera(): void {
  store.focusSelectedCity();
  if (ui.selectedCityCode !== null) {
    viewportRuntime?.focusCity(ui.selectedCityCode);
  }
}

watch(
  () => ui.controls,
  () => {
    viewportRuntime?.renderControls(ui.controls);
  },
  { deep: true },
);

watch(
  () => ui.selectedRenderer,
  (next) => {
    viewportRuntime?.setRenderer(next);
  },
);

watch(
  () => ui.selectedProfile,
  (next) => {
    viewportRuntime?.setProfile(next);
  },
);

onMounted(() => {
  void loadDatasetsManifest();
});

onUnmounted(() => {
  viewportRuntime?.dispose();
  queryController?.dispose();
  queryWorker?.terminate();
  datasetClient?.dispose();
  datasetWorker?.terminate();
});
</script>

<template>
  <div class="sw-shell">
    <aside class="sw-sidebar" aria-label="Controls">
      <header class="sw-header">
        <h1>Shriveling World</h1>
        <span class="sw-phase" data-testid="load-phase">{{ ui.loadPhase }}</span>
      </header>

      <section class="sw-panel">
        <h2>Dataset &amp; Engine</h2>
        <label>
          Dataset
          <select
            data-testid="dataset-select"
            :value="ui.selectedDatasetId"
            @change="store.setDatasetId(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="ds in availableDatasets" :key="ds" :value="ds">
              {{ ds }}
            </option>
          </select>
        </label>

        <label>
          Compute Profile
          <select
            data-testid="profile-select"
            :value="ui.selectedProfile"
            @change="
              store.setProfile(
                ($event.target as HTMLSelectElement).value as ComputeProfile,
              )
            "
          >
            <option value="webgpu">WebGPU</option>
            <option value="webgl2">WebGL2</option>
          </select>
        </label>

        <label>
          Renderer
          <select
            data-testid="renderer-select"
            :value="ui.selectedRenderer"
            @change="
              store.setRenderer(
                ($event.target as HTMLSelectElement).value as SceneRendererKind,
              )
            "
          >
            <option value="three">Three.js</option>
            <option value="babylon">Babylon.js</option>
          </select>
        </label>

        <button
          type="button"
          data-testid="load-dataset-btn"
          @click="onLoadDataset"
        >
          Load Dataset
        </button>

        <label>
          Custom CSVs
          <input
            type="file"
            multiple
            accept=".csv"
            data-testid="csv-file-input"
            @change="onCsvFilesSelected"
          />
        </label>

        <p v-if="loadedSummary" class="sw-summary" data-testid="loaded-summary">
          {{ loadedSummary.datasetId }}: {{ loadedSummary.cityCount }} cities,
          {{ loadedSummary.edgeCount }} edges ({{ loadedSummary.firstYear }}-{{
            loadedSummary.lastYear
          }})
        </p>
      </section>

      <section
        v-if="ui.diagnostics.length > 0"
        class="sw-panel sw-diagnostics"
        data-testid="diagnostics-panel"
      >
        <h2>Diagnostics</h2>
        <div v-for="group in ui.diagnostics" :key="group.file">
          <strong>{{ group.file }}</strong>
          <ul>
            <li v-for="(issue, idx) in group.issues" :key="idx">
              L{{ issue.line ?? "?" }} {{ issue.column ?? "" }}:
              {{ issue.message }} ({{ issue.value ?? "" }})
            </li>
          </ul>
        </div>
      </section>

      <section class="sw-panel">
        <h2>Search &amp; Inspection</h2>
        <label>
          Search cities
          <input
            type="search"
            data-testid="query-input"
            :value="queryText"
            placeholder="City or country..."
            @input="onQueryInput(($event.target as HTMLInputElement).value)"
          />
        </label>

        <ul v-if="queryResults.length > 0" class="sw-results">
          <li v-for="item in queryResults.slice(0, 8)" :key="item.cityCode">
            <button
              type="button"
              data-testid="query-result-item"
              @click="store.selectCity(item.cityCode)"
            >
              {{ item.cityName }} (#{{ item.cityCode }}) —
              {{ item.activeEdgeCount }} edges
            </button>
          </li>
        </ul>

        <p v-if="ui.selectedCityCode !== null" data-testid="selected-city">
          Selected City: #{{ ui.selectedCityCode }} ({{ ui.controls.year }})
        </p>
        <p v-else>No city selected</p>
        <div class="sw-focus-row">
          <button
            type="button"
            data-testid="focus-camera-btn"
            :disabled="ui.selectedCityCode === null"
            @click="onFocusCamera()"
          >
            Focus Camera
          </button>
          <span data-testid="camera-focus-count">{{
            ui.cameraFocusCount
          }}</span>
        </div>
      </section>

      <section class="sw-panel">
        <h2>Model &amp; Scene</h2>
        <label>
          Year ({{ ui.controls.year }})
          <input
            type="range"
            data-testid="year-slider"
            :min="ui.limits.firstYear"
            :max="ui.limits.lastYear"
            :value="ui.controls.year"
            @input="onYearInput(Number(($event.target as HTMLInputElement).value))"
          />
        </label>

        <label>
          Projection Start
          <select
            :value="ui.controls.projectionStart"
            @change="
              store.updateControls({
                projectionStart: ($event.target as HTMLSelectElement)
                  .value as ProjectionKind,
              })
            "
          >
            <option v-for="p in PROJECTION_IDS" :key="p" :value="p">
              {{ p }}
            </option>
          </select>
        </label>

        <label>
          Projection End
          <select
            data-testid="projection-end-select"
            :value="ui.controls.projectionEnd"
            @change="
              store.updateControls({
                projectionEnd: ($event.target as HTMLSelectElement)
                  .value as ProjectionKind,
              })
            "
          >
            <option v-for="p in PROJECTION_IDS" :key="p" :value="p">
              {{ p }}
            </option>
          </select>
        </label>

        <label>
          Blend ({{ ui.controls.projectionPercent }}%)
          <input
            type="range"
            min="0"
            max="100"
            :value="ui.controls.projectionPercent"
            @input="
              store.updateControls({
                projectionPercent: Number(
                  ($event.target as HTMLInputElement).value,
                ),
              })
            "
          />
        </label>

        <label>
          Cone Sectors
          <select
            data-testid="cone-sector-select"
            :value="ui.controls.coneSectorCount"
            @change="
              store.updateControls({
                coneSectorCount: Number(
                  ($event.target as HTMLSelectElement).value,
                ),
              })
            "
          >
            <option
              v-for="s in VALID_CONE_SECTOR_COUNTS"
              :key="s"
              :value="s"
            >{{ s }}</option>
          </select>
        </label>

        <label>
          Curve Mode
          <select
            :value="ui.controls.curveRenderMode"
            @change="
              store.updateControls({
                curveRenderMode: ($event.target as HTMLSelectElement)
                  .value as CurveRenderMode,
              })
            "
          >
            <option value="polyline">Polyline</option>
            <option value="ribbon">Ribbon</option>
            <option value="tube">Tube</option>
          </select>
        </label>

        <div class="sw-layers">
          <label v-for="(visible, key) in ui.controls.visibility" :key="key">
            <input
              type="checkbox"
              :checked="visible"
              @change="
                toggleLayer(
                  key,
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            {{ key }}
          </label>
        </div>
      </section>
    </aside>

    <main class="sw-viewport-wrap">
      <canvas ref="viewportRef" class="sw-viewport" data-testid="viewport-canvas" />
      <div v-if="ui.hoveredCity" class="sw-tooltip" data-testid="hover-tooltip">
        {{ ui.hoveredCity.name }} (#{{ ui.hoveredCity.cityCode }})
      </div>
    </main>
  </div>
</template>

<style scoped>
.sw-shell {
  display: grid;
  grid-template-columns: 320px 1fr;
  height: 100vh;
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: #0f172a;
  color: #e2e8f0;
}
.sw-sidebar {
  overflow-y: auto;
  padding: 1rem;
  border-right: 1px solid #1e293b;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.sw-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.sw-header h1 {
  font-size: 1.1rem;
  margin: 0;
}
.sw-phase {
  font-size: 0.75rem;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  background: #1e293b;
}
.sw-panel {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.75rem;
  border: 1px solid #1e293b;
  border-radius: 6px;
}
.sw-panel h2 {
  font-size: 0.9rem;
  margin: 0;
  color: #94a3b8;
}
.sw-panel label {
  display: flex;
  flex-direction: column;
  font-size: 0.85rem;
  gap: 0.25rem;
}
.sw-summary {
  font-size: 0.8rem;
  color: #94a3b8;
  margin: 0;
}
.sw-results {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.sw-results button {
  width: 100%;
  text-align: left;
  font-size: 0.8rem;
}
.sw-focus-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.sw-layers {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.sw-layers label {
  flex-direction: row;
  align-items: center;
}
.sw-viewport-wrap {
  position: relative;
  width: 100%;
  height: 100%;
}
.sw-viewport {
  width: 100%;
  height: 100%;
  display: block;
}
.sw-tooltip {
  position: absolute;
  top: 1rem;
  left: 1rem;
  background: rgba(15, 23, 42, 0.9);
  padding: 0.4rem 0.75rem;
  border-radius: 4px;
  border: 1px solid #334155;
  pointer-events: none;
}
</style>
