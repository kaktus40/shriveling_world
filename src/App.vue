<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import type { CityQueryResultItem } from "./compute/generators/query-index-runtime/generator.js";
import type {
  ComputeProfile,
  ConeRestrictionMode,
  CoreError,
  CsvSourceInput,
  SceneRendererKind,
} from "./contracts/index.js";
import { PROJECTION_IDS } from "./geometry/projections.js";
import AngleProtractor from "./ui/AngleProtractor.vue";
import ArcsLegend from "./ui/ArcsLegend.vue";
import {
  parseArticlePreset,
  serializeArticlePreset,
} from "./ui/article-preset.js";
import CrossSection2D from "./ui/CrossSection2D.vue";
import type { CrossSection2DResult } from "./ui/cross-section.js";
import { composeHighResPng } from "./ui/png-exporter.js";
import {
  type ConeShapeMode,
  type CorridorProfileMode,
  type CsvDiagnosticItem,
  type CurveShapeMode,
  createUiShellStore,
  formatValidationReportTxt,
  getDefaultModeColor,
  type ModeArcElevation,
  type ModeCurveShape,
  type ProjectionKind,
  VALID_CONE_SECTOR_COUNTS,
} from "./ui/shell-state.js";
import TimeSpaceScale from "./ui/TimeSpaceScale.vue";
import {
  createViewportRuntime,
  type ViewportRuntime,
  type YearAngleMetrics,
} from "./ui/viewport-runtime.js";
import YearBadge from "./ui/YearBadge.vue";
import {
  advanceAnimationYearFloat,
  YEAR_ANIMATION_SPEEDS,
  type YearAnimationSpeed,
} from "./ui/year-animation.js";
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
  coneLengthMeters?: number;
  coneLengthRatio?: number;
} | null>(null);
const queryText = ref("");
const queryResults = ref<readonly CityQueryResultItem[]>([]);
const viewportRef = ref<HTMLCanvasElement | null>(null);
const exportWithCountries = ref(true);
declare const __APP_VERSION__: string | undefined;
declare const __APP_COMMIT__: string | undefined;
declare const __APP_BUILD_DATE__: string | undefined;
const appVersion =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.1.0";
const appCommit =
  typeof __APP_COMMIT__ !== "undefined" ? __APP_COMMIT__ : "dev";
const appBuildDate =
  typeof __APP_BUILD_DATE__ !== "undefined" ? __APP_BUILD_DATE__ : "";
const pngScaleFactor = ref<1 | 2 | 4>(2);
const pngIncludeOverlays = ref(true);
const pngIncludeAttribution = ref(true);
const presetStatus = ref("");
const variantBenchmarkSummary = ref("");
const variantGroups = computed(() => {
  void datasetVersion.value;
  return viewportRuntime?.getVariantGroups() ?? [];
});

async function onBenchmarkVariants(): Promise<void> {
  if (!viewportRuntime || !loadedSummary.value) return;
  variantBenchmarkSummary.value = "Running parity benchmark…";
  const res = await viewportRuntime.benchmarkConeVariants(ui.controls);
  if (!res) {
    variantBenchmarkSummary.value = "";
    return;
  }
  variantBenchmarkSummary.value = `O7: ${res.o7Ms.toFixed(1)} ms · Exhaustive: ${res.exhaustiveMs.toFixed(1)} ms · Max Δ: ${res.maxDiffMeters.toFixed(2)} m`;
}
const tsdocUrl = `${import.meta.env.BASE_URL ?? "/"}docs/index.html`;

type TabId = "general" | "cones" | "layers" | "cities" | "export";
const MENU_TABS: readonly { id: TabId; icon: string; label: string }[] = [
  { id: "general", icon: "⚙", label: "General" },
  { id: "cones", icon: "🔺", label: "Cones & Borders" },
  { id: "layers", icon: "🎨", label: "Layers & Arcs" },
  { id: "cities", icon: "🔍", label: "Cities" },
  { id: "export", icon: "📦", label: "Export" },
];
const activeTab = ref<TabId | null>("general");
const showAngleProtractor = ref(true);
const showTimeScale = ref(true);
const showArcsLegend = ref(true);
const showYearBadge = ref(true);
const crossSectionPickActive = ref(false);
const crossSectionCityA = ref<{ cityIndex: number; cityName: string } | null>(
  null,
);
const crossSectionCityB = ref<{ cityIndex: number; cityName: string } | null>(
  null,
);
const crossSectionData = computed<CrossSection2DResult | null>(() => {
  void datasetVersion.value;
  if (
    !viewportRuntime ||
    !loadedSummary.value ||
    !crossSectionCityA.value ||
    !crossSectionCityB.value
  ) {
    return null;
  }
  return viewportRuntime.getCrossSectionData(
    crossSectionCityA.value.cityIndex,
    crossSectionCityB.value.cityIndex,
    ui.controls.year,
    ui.controls.coneShapeMode,
    ui.controls.modeCurveShapes,
    ui.controls.modeColors,
  );
});

function toggleCrossSectionMode(): void {
  crossSectionPickActive.value = !crossSectionPickActive.value;
  if (!crossSectionPickActive.value) {
    crossSectionCityA.value = null;
    crossSectionCityB.value = null;
    viewportRuntime?.setCrossSectionCities(null, null);
  }
}

function resetCrossSectionPick(): void {
  crossSectionCityA.value = null;
  crossSectionCityB.value = null;
  crossSectionPickActive.value = true;
  viewportRuntime?.setCrossSectionCities(null, null);
}

let pointerDownPos: { x: number; y: number } | null = null;
function onViewportPointerDown(ev: PointerEvent): void {
  pointerDownPos = { x: ev.clientX, y: ev.clientY };
}
function onViewportPointerUp(ev: PointerEvent): void {
  if (!pointerDownPos || !crossSectionPickActive.value || !viewportRuntime) {
    pointerDownPos = null;
    return;
  }
  const dist = Math.hypot(
    ev.clientX - pointerDownPos.x,
    ev.clientY - pointerDownPos.y,
  );
  pointerDownPos = null;
  if (dist > 5) return;
  const hit = viewportRuntime.pickCityAtScreen(ev.clientX, ev.clientY);
  if (!hit) return;
  if (!crossSectionCityA.value || crossSectionCityB.value) {
    crossSectionCityA.value = {
      cityIndex: hit.cityIndex,
      cityName: hit.cityName,
    };
    crossSectionCityB.value = null;
    viewportRuntime.setCrossSectionCities(hit.cityIndex, null);
  } else if (hit.cityIndex !== crossSectionCityA.value.cityIndex) {
    crossSectionCityB.value = {
      cityIndex: hit.cityIndex,
      cityName: hit.cityName,
    };
    viewportRuntime.setCrossSectionCities(
      crossSectionCityA.value.cityIndex,
      hit.cityIndex,
    );
  }
}
const isYearPlaying = ref(false);
const yearPlaySpeed = ref<YearAnimationSpeed>(1);
let yearPlayTimer: number | null = null;
let lastYearFrameTs = 0;

function stopYearPlay(): void {
  if (yearPlayTimer !== null) {
    cancelAnimationFrame(yearPlayTimer);
    yearPlayTimer = null;
  }
  isYearPlaying.value = false;
}

function startYearPlay(): void {
  stopYearPlay();
  isYearPlaying.value = true;
  lastYearFrameTs = performance.now();
  const stepFrame = (now: number) => {
    if (!isYearPlaying.value) return;
    const dtSec = (now - lastYearFrameTs) / 1000;
    if (dtSec >= 0.033) {
      lastYearFrameTs = now;
      const nextYear = advanceAnimationYearFloat(
        ui.controls.year,
        ui.limits.firstYear,
        ui.limits.lastYear,
        dtSec * yearPlaySpeed.value,
      );
      store.updateControls({ year: nextYear });
    }
    yearPlayTimer = requestAnimationFrame(stepFrame);
  };
  yearPlayTimer = requestAnimationFrame(stepFrame);
}

function toggleYearPlay(): void {
  if (isYearPlaying.value) {
    stopYearPlay();
  } else {
    startYearPlay();
  }
}

function onYearSpeedChange(speed: number): void {
  yearPlaySpeed.value = speed as YearAnimationSpeed;
  if (isYearPlaying.value) {
    startYearPlay();
  }
}
const metersPerPixel = ref(10_000);
const datasetVersion = ref(0);
const angleMetrics = computed<YearAngleMetrics | null>(() => {
  void datasetVersion.value;
  if (!loadedSummary.value || !viewportRuntime) return null;
  return viewportRuntime.getYearAngleMetrics(
    ui.controls.year,
    ui.controls.modeCurveShapes,
  );
});

if (typeof window !== "undefined") {
  setInterval(() => {
    if (!showTimeScale.value || !viewportRuntime || !loadedSummary.value) {
      return;
    }
    const next = viewportRuntime.getMetersPerPixel();
    if (
      Math.abs(next - metersPerPixel.value) /
        Math.max(1, metersPerPixel.value) >
      0.01
    ) {
      metersPerPixel.value = next;
    }
  }, 150);
}

function toggleTab(id: TabId): void {
  activeTab.value = activeTab.value === id ? null : id;
}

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
      const metrics = viewportRuntime.setDataset(prepared, geojson);
      datasetVersion.value += 1;
      if (loadedSummary.value) {
        loadedSummary.value = {
          ...loadedSummary.value,
          coneLengthMeters: metrics.coneLengthMeters,
          coneLengthRatio: metrics.coneLengthRatio,
        };
      }
      viewportRuntime.renderControls(ui.controls);
      if (
        prepared.validationWarnings &&
        prepared.validationWarnings.length > 0
      ) {
        store.setWarningDiagnostics(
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
  stopYearPlay();
  crossSectionCityA.value = null;
  crossSectionCityB.value = null;
  viewportRuntime?.setCrossSectionCities(null, null);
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
      year: Math.round(year),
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

function downloadBinary(
  bytes: Uint8Array,
  filename: string,
  mime: string,
): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function onExportPng(): Promise<void> {
  if (!viewportRuntime || !loadedSummary.value) return;
  const frame = viewportRuntime.captureCanvasPng(pngScaleFactor.value);
  if (!frame) return;
  const blob = await composeHighResPng({
    baseImageDataUrl: frame.dataUrl,
    width: frame.width,
    height: frame.height,
    scaleFactor: pngScaleFactor.value,
    includeOverlays: pngIncludeOverlays.value,
    includeAttribution: pngIncludeAttribution.value,
    year: Math.round(ui.controls.year),
    angleMetrics: angleMetrics.value,
    metersPerPixel: metersPerPixel.value,
    modeColors: ui.controls.modeColors,
    modeCurveShapes: ui.controls.modeCurveShapes,
    defaultCurveShape: ui.controls.curveShape,
    showYearBadge: showYearBadge.value,
    showTimeScale: showTimeScale.value,
    showArcsLegend: showArcsLegend.value,
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `shriveling-${loadedSummary.value.datasetId}-${Math.round(ui.controls.year)}-${pngScaleFactor.value}x.png`;
  a.click();
  URL.revokeObjectURL(url);
}

function onExportPreset(): void {
  if (!loadedSummary.value) return;
  const json = serializeArticlePreset({
    datasetId: loadedSummary.value.datasetId,
    controls: ui.controls,
    camera: viewportRuntime?.getCameraSnapshot() ?? null,
    hud: {
      showAngleProtractor: showAngleProtractor.value,
      showTimeScale: showTimeScale.value,
      showArcsLegend: showArcsLegend.value,
      showYearBadge: showYearBadge.value,
    },
  });
  const bytes = new TextEncoder().encode(json);
  downloadBinary(
    bytes,
    `preset-${loadedSummary.value.datasetId}-${ui.controls.year}.json`,
    "application/json;charset=utf-8",
  );
  presetStatus.value = "Preset saved.";
}

async function onImportPreset(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    const preset = parseArticlePreset(text);
    if (
      preset.datasetId &&
      preset.datasetId !== ui.selectedDatasetId &&
      availableDatasets.value.includes(preset.datasetId)
    ) {
      store.setDatasetId(preset.datasetId);
      await onLoadDataset();
    }
    store.updateControls(preset.controls);
    if (preset.hud) {
      showAngleProtractor.value = preset.hud.showAngleProtractor;
      showTimeScale.value = preset.hud.showTimeScale;
      showArcsLegend.value = preset.hud.showArcsLegend;
      showYearBadge.value = preset.hud.showYearBadge;
    }
    if (preset.camera) {
      viewportRuntime?.applyCameraSnapshot(preset.camera);
    }
    presetStatus.value = `Preset loaded (${preset.datasetId}, ${preset.controls.year ?? ui.controls.year}).`;
  } catch (err) {
    presetStatus.value = `Preset error: ${String(err)}`;
  }
}

function onExportObj(): void {
  const zip = viewportRuntime?.exportModelObj({
    includeCountries: exportWithCountries.value,
  });
  if (zip) downloadBinary(zip, "scene.zip", "application/zip");
}

function onExportGlb(): void {
  const glb = viewportRuntime?.exportModelGlb({
    includeCountries: exportWithCountries.value,
  });
  if (glb) downloadBinary(glb, "scene.glb", "model/gltf-binary");
}

function onExportDiagnosticsReport(): void {
  if (ui.diagnostics.length === 0 && !loadedSummary.value) return;
  const datasetId =
    loadedSummary.value?.datasetId ?? ui.selectedDatasetId ?? "dataset";
  const report =
    ui.diagnostics.length > 0
      ? formatValidationReportTxt(datasetId, ui.diagnostics)
      : `${formatValidationReportTxt(datasetId, [])}No validation issues detected.\n`;
  const bytes = new TextEncoder().encode(report);
  const safeId = datasetId.replace(/[^a-zA-Z0-9._-]+/g, "_");
  downloadBinary(
    bytes,
    `${safeId}-validation-report.txt`,
    "text/plain;charset=utf-8",
  );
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

async function checkLatestVersionAndReload(): Promise<void> {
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

onMounted(() => {
  void checkLatestVersionAndReload();
  void loadDatasetsManifest();
});

onUnmounted(() => {
  stopYearPlay();
  viewportRuntime?.dispose();
  queryController?.dispose();
  queryWorker?.terminate();
  datasetClient?.dispose();
  datasetWorker?.terminate();
});
</script>

<template>
  <div class="sw-shell">
    <!-- Full-width top time bar -->
    <header class="sw-topbar" aria-label="Time & Status">
      <h1 class="sw-brand">Shriveling World</h1>
      <div class="sw-timebar">
        <button
          type="button"
          class="sw-year-play-btn"
          data-testid="year-play-toggle"
          :title="isYearPlaying ? 'Pause temporal animation' : 'Play temporal animation'"
          :disabled="!loadedSummary"
          @click="toggleYearPlay"
        >
          {{ isYearPlaying ? "⏸" : "▶" }}
        </button>
        <select
          class="sw-year-speed-select"
          data-testid="year-speed-select"
          aria-label="Animation speed"
          :value="yearPlaySpeed"
          @change="onYearSpeedChange(Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="spd in YEAR_ANIMATION_SPEEDS" :key="spd" :value="spd">
            {{ spd }}x
          </option>
        </select>
        <span class="sw-year-bound">{{ ui.limits.firstYear }}</span>
        <input
          type="range"
          class="sw-year-slider"
          data-testid="year-slider"
          :min="ui.limits.firstYear"
          :max="ui.limits.lastYear"
          step="0.1"
          :value="ui.controls.year"
          @input="onYearInput(Number(($event.target as HTMLInputElement).value))"
        />
        <span class="sw-year-bound">{{ ui.limits.lastYear }}</span>
        <span class="sw-year-current">{{ Math.round(ui.controls.year) }}</span>
      </div>
      <div class="sw-header-actions">
        <a class="sw-doc-link" :href="tsdocUrl" target="_blank" rel="noopener">TSDoc</a>
        <span class="sw-phase" data-testid="load-phase">{{ ui.loadPhase }}</span>
      </div>
    </header>

    <!-- Left discrete icon-tab rail + slide-out drawer -->
    <div class="sw-left-dock">
      <nav class="sw-tab-rail" aria-label="Menu sections">
        <button
          v-for="tab in MENU_TABS"
          :key="tab.id"
          type="button"
          class="sw-tab-btn"
          :class="{ 'is-active': activeTab === tab.id }"
          :data-testid="`tab-${tab.id}`"
          :aria-expanded="activeTab === tab.id"
          @click="toggleTab(tab.id)"
        >
          <span class="sw-tab-icon" aria-hidden="true">{{ tab.icon }}</span>
          <span class="sw-tab-label">{{ tab.label }}</span>
        </button>
      </nav>

      <aside
        v-show="activeTab !== null"
        class="sw-drawer"
        aria-label="Controls"
      >
        <section v-show="activeTab === 'general'" class="sw-panel">
          <h2>Dataset &amp; Engine</h2>
          <p class="sw-hint" data-testid="app-version">
            Version {{ appVersion }} ({{ appCommit }}<template v-if="appBuildDate"> · {{ appBuildDate }} UTC</template>)
          </p>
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
            Custom CSVs / GeoJSON
            <input
              type="file"
              multiple
              accept=".csv,.geojson"
              data-testid="csv-file-input"
              @change="onCsvFilesSelected"
            />
          </label>

          <p v-if="loadedSummary" class="sw-summary" data-testid="loaded-summary">
            {{ loadedSummary.datasetId }}: {{ loadedSummary.cityCount }} cities,
            {{ loadedSummary.edgeCount }} edges ({{ loadedSummary.firstYear }}-{{
              loadedSummary.lastYear
            }})<span v-if="loadedSummary.coneLengthRatio !== undefined">
              — Cone ratio: {{ loadedSummary.coneLengthRatio.toFixed(4) }} ({{
                Math.round((loadedSummary.coneLengthMeters ?? 0) / 1000)
              }} km, historical: 0.99)</span
            >
          </p>

          <div
            v-if="ui.diagnostics.length > 0"
            class="sw-diagnostics"
            data-testid="diagnostics-panel"
          >
            <div class="sw-diagnostics-head">
              <h3>Diagnostics</h3>
              <button
                type="button"
                data-testid="export-diagnostics-btn"
                @click="onExportDiagnosticsReport"
              >
                Export Report (.txt)
              </button>
            </div>
            <div v-for="group in ui.diagnostics" :key="group.file">
              <strong>{{ group.file }} ({{ group.issues.length }})</strong>
              <ul>
                <li
                  v-for="(issue, idx) in group.issues.slice(0, 30)"
                  :key="idx"
                >
                  L{{ issue.line ?? "?" }} {{ issue.column ?? "" }}:
                  {{ issue.message }} ({{ issue.value ?? "" }})
                </li>
                <li v-if="group.issues.length > 30">
                  … +{{ group.issues.length - 30 }} more (export .txt for full
                  list)
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section v-show="activeTab === 'cones'" class="sw-panel">
          <h2>Cones &amp; Borders</h2>
          <label>
            Cone Geometry
            <select
              data-testid="cone-shape-select"
              :value="ui.controls.coneShapeMode"
              @change="
                store.updateControls({
                  coneShapeMode: ($event.target as HTMLSelectElement)
                    .value as ConeShapeMode,
                })
              "
            >
              <option value="deformed">
                Saddles from fast terrestrial modes
              </option>
              <option value="road-only">Simple (Road slope only)</option>
              <option value="fastest-terrestrial">
                Cone slope by fastest terrestrial mode
              </option>
            </select>
          </label>

          <label v-if="ui.controls.coneShapeMode === 'deformed'">
            Saddle Profile
            <select
              data-testid="corridor-profile-select"
              :value="ui.controls.corridorProfileMode"
              @change="
                store.updateControls({
                  corridorProfileMode: ($event.target as HTMLSelectElement)
                    .value as CorridorProfileMode,
                })
              "
            >
              <option value="smooth">Smooth (arc &amp; cone fillet)</option>
              <option value="ogive">Ogive (rounded arc, angled cone)</option>
              <option value="angular">Angular (sharp ridge)</option>
              <option value="far-cone">Far Cone (straight to far cone)</option>
            </select>
          </label>

          <label v-if="ui.controls.coneShapeMode === 'deformed'">
            Saddle Width ({{ ui.controls.saddleWidthKm }} km)
            <input
              type="range"
              data-testid="saddle-width-slider"
              min="20"
              max="250"
              step="5"
              :value="ui.controls.saddleWidthKm"
              @input="
                store.updateControls({
                  saddleWidthKm: Number(
                    ($event.target as HTMLInputElement).value,
                  ),
                })
              "
            />
          </label>

          <label>
            Cone Restriction
            <select
              data-testid="cone-restriction-select"
              :value="ui.controls.coneRestrictionMode"
              @change="
                store.updateControls({
                  coneRestrictionMode: ($event.target as HTMLSelectElement)
                    .value as ConeRestrictionMode,
                })
              "
            >
              <option value="raw">None (Raw)</option>
              <option value="cones-only">Cones only</option>
              <option value="countries-only">Borders only</option>
              <option value="countries-and-cones">Borders &amp; Cones</option>
            </select>
          </label>

          <label title="Angular sectors for KNN neighbor intersection grouping (does not change cone facet resolution)">
            KNN Neighbor Sectors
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

          <label title="Number of radial facets per cone (12 to 360; higher values eliminate seam gaps)">
            Cone Facets ({{ ui.controls.coneFacetCount }})
            <input
              type="range"
              min="12"
              max="360"
              step="12"
              :value="ui.controls.coneFacetCount"
              @input="
                store.updateControls({
                  coneFacetCount: Number(
                    ($event.target as HTMLInputElement).value,
                  ),
                })
              "
            />
          </label>

          <label>
            Neighbors (k = {{ ui.controls.kSelectedNeighbor }})
            <input
              type="range"
              data-testid="k-neighbor-slider"
              min="0"
              :max="ui.limits.neighborLimit"
              :value="ui.controls.kSelectedNeighbor"
              @input="
                store.updateControls({
                  kSelectedNeighbor: Number(
                    ($event.target as HTMLInputElement).value,
                  ),
                })
              "
            />
          </label>

          <label>
            Country Extrusion ({{ ui.controls.countryExtrusion }}% R)
            <input
              type="range"
              data-testid="country-extrusion-slider"
              min="0"
              max="90"
              step="1"
              :value="ui.controls.countryExtrusion"
              @input="
                store.updateControls({
                  countryExtrusion: Number(
                    ($event.target as HTMLInputElement).value,
                  ),
                })
              "
            />
          </label>

          <label>
            Depth Scale (zCoeff = {{ ui.controls.zCoeff.toFixed(2) }})
            <input
              type="range"
              data-testid="z-coeff-slider"
              min="0.05"
              max="10"
              step="0.05"
              :value="ui.controls.zCoeff"
              @input="
                store.updateControls({
                  zCoeff: Number(($event.target as HTMLInputElement).value),
                })
              "
            />
          </label>

          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="cone-texture-toggle"
              :checked="ui.controls.useConeTexture"
              @change="
                store.updateControls({
                  useConeTexture: ($event.target as HTMLInputElement).checked,
                })
              "
            />
            Cone texture
          </label>
          <label>
            Cone color
            <input
              type="color"
              data-testid="cone-color-input"
              :value="ui.controls.coneColor"
              @input="
                store.updateControls({
                  coneColor: ($event.target as HTMLInputElement).value,
                  useConeTexture: false,
                })
              "
            />
          </label>
          <label>
            Cone opacity ({{ Math.round(ui.controls.coneOpacity * 100) }}%)
            <input
              type="range"
              min="0.2"
              max="1"
              step="0.05"
              data-testid="cone-opacity-slider"
              :value="ui.controls.coneOpacity"
              @input="
                store.updateControls({
                  coneOpacity: Number(($event.target as HTMLInputElement).value),
                })
              "
            />
          </label>
          <label>
            Shrivel ↔ Anamorphosis ({{ ui.controls.anamorphosisPercent }}%)
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              data-testid="anamorphosis-slider"
              :value="ui.controls.anamorphosisPercent"
              @input="
                store.updateControls({
                  anamorphosisPercent: Number(
                    ($event.target as HTMLInputElement).value,
                  ),
                })
              "
            />
          </label>
          <div
            v-if="variantGroups.length > 0"
            class="sw-modes-panel"
            data-testid="variant-groups-panel"
          >
            <h3>Algorithm Variants</h3>
            <div
              v-for="vg in variantGroups"
              :key="vg.group"
              class="sw-variant-group"
              :data-testid="`variant-group-${vg.group}`"
            >
              <span class="sw-variant-title">{{ vg.group }}</span>
              <label
                v-for="opt in vg.options"
                :key="opt.id"
                class="sw-export-check"
              >
                <input
                  type="radio"
                  :name="`variant-${vg.group}`"
                  :value="opt.id"
                  :data-testid="`variant-radio-${opt.id}`"
                  :checked="
                    (ui.controls.activeVariants[vg.group] ??
                      vg.activeGeneratorId) === opt.id
                  "
                  @change="
                    store.updateControls({
                      activeVariants: {
                        ...ui.controls.activeVariants,
                        [vg.group]: opt.id,
                      },
                    })
                  "
                />
                {{ opt.label }}
              </label>
            </div>
            <button
              type="button"
              data-testid="compare-variants-btn"
              :disabled="!loadedSummary"
              @click="onBenchmarkVariants"
            >
              Compare O7 vs Exhaustive
            </button>
            <p
              v-if="variantBenchmarkSummary"
              class="sw-hint"
              data-testid="variant-benchmark-summary"
            >
              {{ variantBenchmarkSummary }}
            </p>
          </div>
          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="saddle-texture-toggle"
              :checked="ui.controls.useSaddleTexture"
              @change="
                store.updateControls({
                  useSaddleTexture: ($event.target as HTMLInputElement).checked,
                })
              "
            />
            Saddle texture
          </label>
          <label>
            Saddle color
            <input
              type="color"
              data-testid="saddle-color-input"
              :value="ui.controls.saddleColor"
              @input="
                store.updateControls({
                  saddleColor: ($event.target as HTMLInputElement).value,
                  useSaddleTexture: false,
                })
              "
            />
          </label>
          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="angle-protractor-toggle"
              v-model="showAngleProtractor"
            />
            Angle measurement tool
          </label>
          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="time-scale-toggle"
              v-model="showTimeScale"
            />
            Time-space scale
          </label>
          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="arcs-legend-toggle"
              v-model="showArcsLegend"
            />
            Arcs legend
          </label>
          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="year-badge-toggle"
              v-model="showYearBadge"
            />
            Year overlay
          </label>
          <div class="sw-modes-panel">
            <h3>Navigation &amp; Light</h3>
            <label>
              Camera view
              <select
                data-testid="camera-mode-select"
                :value="ui.controls.cameraMode"
                @change="
                  store.updateControls({
                    cameraMode: ($event.target as HTMLSelectElement).value as
                      | 'orthographic'
                      | 'perspective',
                  })
                "
              >
                <option value="orthographic">Orthographic</option>
                <option value="perspective">Perspective</option>
              </select>
            </label>
            <label class="sw-export-check">
              <input
                type="checkbox"
                data-testid="auto-fit-screen-toggle"
                :checked="ui.controls.autoFitScreen"
                @change="
                  store.updateControls({
                    autoFitScreen: ($event.target as HTMLInputElement).checked,
                  })
                "
              />
              Keep geometries in screen
            </label>
            <label>
              Ambient Light ({{ ui.controls.lightAmbient.toFixed(2) }})
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                :value="ui.controls.lightAmbient"
                @input="
                  store.updateControls({
                    lightAmbient: Number(
                      ($event.target as HTMLInputElement).value,
                    ),
                  })
                "
              />
            </label>
            <label>
              Relief Light ({{ ui.controls.lightIntensity.toFixed(2) }})
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                :value="ui.controls.lightIntensity"
                @input="
                  store.updateControls({
                    lightIntensity: Number(
                      ($event.target as HTMLInputElement).value,
                    ),
                  })
                "
              />
            </label>
            <label>
              Light Angle ({{ Math.round(ui.controls.lightAzimuthDeg) }}°)
              <input
                type="range"
                min="0"
                max="360"
                step="5"
                :value="ui.controls.lightAzimuthDeg"
                @input="
                  store.updateControls({
                    lightAzimuthDeg: Number(
                      ($event.target as HTMLInputElement).value,
                    ),
                  })
                "
              />
            </label>
          </div>
        </section>

        <section v-show="activeTab === 'layers'" class="sw-panel">
          <h2>Layers &amp; Arcs</h2>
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
          <p
            v-if="angleMetrics"
            class="sw-modes-globals"
            data-testid="layers-speed-summary"
          >
            <strong
              >SMax: {{ Math.round(angleMetrics.vMaxKph) }} km/h · SRoad:
              {{ Math.round(angleMetrics.vRoadKph) }} km/h</strong
            >
            <br />
            <strong
              >SpeedRatio: x
              {{
                angleMetrics.vRoadKph > 0
                  ? (angleMetrics.vMaxKph / angleMetrics.vRoadKph).toFixed(2)
                  : "—"
              }}</strong
            >
          </p>
          <label>
            Curve shape
            <select
              data-testid="curve-shape-select"
              :value="ui.controls.curveShape"
              @change="
                store.updateControls({
                  curveShape: ($event.target as HTMLSelectElement)
                    .value as CurveShapeMode,
                })
              "
            >
              <option value="smooth">Smooth (Bezier)</option>
              <option value="broken">Broken (2-segment)</option>
            </select>
          </label>
          <label v-if="ui.controls.curveShape === 'smooth'">
            Bezier Anchor Points ({{ ui.controls.curvePointsPerCurve }})
            <div style="display: flex; gap: 6px; align-items: center;">
              <input
                type="range"
                data-testid="curve-points-slider"
                min="6"
                max="64"
                step="2"
                :value="ui.controls.curvePointsPerCurve"
                @input="
                  store.updateControls({
                    curvePointsPerCurve: Number(
                      ($event.target as HTMLInputElement).value,
                    ),
                  })
                "
              />
              <input
                type="number"
                data-testid="curve-points-input"
                min="6"
                max="64"
                step="1"
                style="width: 54px;"
                :value="ui.controls.curvePointsPerCurve"
                @change="
                  store.updateControls({
                    curvePointsPerCurve: Number(
                      ($event.target as HTMLInputElement).value,
                    ),
                  })
                "
              />
            </div>
          </label>
          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="terrestrial-arcs-toggle"
              :checked="ui.controls.showTerrestrialArcs"
              @change="
                store.updateControls({
                  showTerrestrialArcs: ($event.target as HTMLInputElement)
                    .checked,
                })
              "
            />
            Terrestrial arcs (Train/HST/Highway)
          </label>
          <label>
            Arc Thickness ({{ ui.controls.arcThickness }} ·
            {{
              ui.controls.arcThickness > 1
                ? `${ui.controls.arcThickness * 100} m radius`
                : "1 px"
            }})
            <div style="display: flex; gap: 6px; align-items: center;">
              <input
                type="range"
                data-testid="arc-thickness-slider"
                min="1"
                max="50"
                step="1"
                :value="ui.controls.arcThickness"
                @input="
                  store.updateControls({
                    arcThickness: Number(
                      ($event.target as HTMLInputElement).value,
                    ),
                  })
                "
              />
              <input
                type="number"
                data-testid="arc-thickness-input"
                min="1"
                max="50"
                step="1"
                style="width: 54px;"
                :value="ui.controls.arcThickness"
                @change="
                  store.updateControls({
                    arcThickness: Number(
                      ($event.target as HTMLInputElement).value,
                    ),
                  })
                "
              />
            </div>
          </label>

          <div
            v-if="angleMetrics"
            class="sw-modes-panel"
            data-testid="transport-modes-panel"
          >
            <h3>Transport Modes ({{ angleMetrics.year }})</h3>
            <p class="sw-modes-globals">
              SMax: <strong>{{ Math.round(angleMetrics.vMaxKph) }} km/h</strong>
              · SRoad:
              <strong>{{ Math.round(angleMetrics.vRoadKph) }} km/h</strong>
              (α={{ ((angleMetrics.roadAlphaRadians * 180) / Math.PI).toFixed(1) }}°)
              <br />
              SpeedRatio:
              <strong
                >x
                {{
                  angleMetrics.vRoadKph > 0
                    ? (angleMetrics.vMaxKph / angleMetrics.vRoadKph).toFixed(2)
                    : "—"
                }}</strong
              >
            </p>
            <ul class="sw-modes-list">
              <li
                v-for="m in angleMetrics.modeSpeeds"
                :key="m.code"
                :class="{ 'is-inactive': !m.active }"
              >
                <span class="sw-mode-name">
                  {{ m.name }}
                  <small
                    >({{ m.terrestrial ? "cones" : "curves" }})</small
                  >
                </span>
                <span class="sw-mode-val">
                  <template v-if="m.active && m.speedKph !== null">
                    {{ Math.round(m.speedKph) }} km/h
                  </template>
                  <template v-else>inactive</template>
                </span>
                <select
                  class="sw-mode-shape"
                  title="ignore this transport mode in the geographical time-space model"
                  :value="
                    ui.controls.modeCurveShapes[m.code] ?? ui.controls.curveShape
                  "
                  @change="
                    store.updateControls({
                      modeCurveShapes: {
                        ...ui.controls.modeCurveShapes,
                        [m.code]: ($event.target as HTMLSelectElement)
                          .value as ModeCurveShape,
                      },
                    })
                  "
                >
                  <option value="smooth">Smooth</option>
                  <option value="broken">Broken</option>
                  <option
                    value="ignore"
                    title="ignore this transport mode in the geographical time-space model"
                  >Ignore</option>
                </select>
                <select
                  v-if="m.terrestrial && !m.isRoad"
                  class="sw-mode-shape"
                  :data-testid="`mode-elev-${m.code}`"
                  title="Draw terrestrial arc below or above the city plane"
                  :value="ui.controls.modeArcElevations[m.code] ?? 'below'"
                  @change="
                    store.updateControls({
                      modeArcElevations: {
                        ...ui.controls.modeArcElevations,
                        [m.code]: ($event.target as HTMLSelectElement)
                          .value as ModeArcElevation,
                      },
                    })
                  "
                >
                  <option value="below">Under</option>
                  <option value="above">Above</option>
                </select>
                <input
                  type="color"
                  class="sw-mode-color"
                  :title="`${m.name} color`"
                  :value="
                    ui.controls.modeColors[m.code] ??
                    getDefaultModeColor(m.code, m.terrestrial, m.isRoad)
                  "
                  @input="
                    store.updateControls({
                      modeColors: {
                        ...ui.controls.modeColors,
                        [m.code]: ($event.target as HTMLInputElement).value,
                      },
                    })
                  "
                />
              </li>
            </ul>
          </div>

        </section>

        <section v-show="activeTab === 'cities'" class="sw-panel">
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
          <hr />
          <div class="sw-modes-panel">
            <h3>2D Cross-Section</h3>
            <button
              type="button"
              data-testid="cross-section-toggle"
              :disabled="!loadedSummary"
              @click="toggleCrossSectionMode"
            >
              {{
                crossSectionPickActive
                  ? "Disable 2D Cross-Section"
                  : "Pick 2 Cities on Map"
              }}
            </button>
            <p v-if="crossSectionPickActive" class="sw-hint">
              {{
                !crossSectionCityA
                  ? "Click City A on the 3D view…"
                  : !crossSectionCityB
                    ? `City A: ${crossSectionCityA.cityName} — click City B…`
                    : `${crossSectionCityA.cityName} ↔ ${crossSectionCityB.cityName}`
              }}
            </p>
          </div>
        </section>

        <section v-show="activeTab === 'export'" class="sw-panel">
          <h2>Export Model</h2>
          <label class="sw-export-check">
            <input type="checkbox" v-model="exportWithCountries" />
            Export with countries
          </label>
          <button
            type="button"
            data-testid="export-glb-btn"
            :disabled="!loadedSummary"
            @click="onExportGlb"
          >
            Export GLB (Blender)
          </button>
          <button
            type="button"
            data-testid="export-obj-btn"
            :disabled="!loadedSummary"
            @click="onExportObj"
          >
            Export OBJ (scene.zip)
          </button>
          <button
            type="button"
            data-testid="export-validation-report-btn"
            :disabled="ui.diagnostics.length === 0 && !loadedSummary"
            @click="onExportDiagnosticsReport"
          >
            Export Validation Report (.txt)
          </button>

          <hr />
          <h3>Image Export (.png)</h3>
          <label>
            Resolution scale
            <select
              data-testid="export-png-scale"
              :value="pngScaleFactor"
              @change="
                pngScaleFactor = Number(
                  ($event.target as HTMLSelectElement).value,
                ) as 1 | 2 | 4
              "
            >
              <option :value="1">1x (Screen)</option>
              <option :value="2">2x (Publication)</option>
              <option :value="4">4x (Poster)</option>
            </select>
          </label>
          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="export-png-overlays"
              v-model="pngIncludeOverlays"
            />
            Include floating HUD boxes
          </label>
          <label class="sw-export-check">
            <input
              type="checkbox"
              data-testid="export-png-attribution"
              v-model="pngIncludeAttribution"
            />
            Include CC-BY attribution
          </label>
          <button
            type="button"
            data-testid="export-png-btn"
            :disabled="!loadedSummary"
            @click="onExportPng"
          >
            Export Image (.png)
          </button>

          <hr />
          <h3>Article Preset (.json)</h3>
          <button
            type="button"
            data-testid="export-preset-btn"
            :disabled="!loadedSummary"
            @click="onExportPreset"
          >
            Save Article Preset (.json)
          </button>
          <label>
            Load Article Preset (.json)
            <input
              type="file"
              accept=".json,application/json"
              data-testid="import-preset-input"
              @change="onImportPreset"
            />
          </label>
          <p v-if="presetStatus" class="sw-hint" data-testid="preset-status">
            {{ presetStatus }}
          </p>
        </section>
      </aside>
    </div>

    <!-- Historical draggable/rotatable/scalable cone angle protractor -->
    <AngleProtractor
      v-if="showAngleProtractor && angleMetrics"
      :metrics="angleMetrics"
      @close="showAngleProtractor = false"
    />

    <!-- Draggable/rotatable zoom-reactive time-space scale -->
    <TimeSpaceScale
      v-if="showTimeScale && angleMetrics"
      :meters-per-pixel="metersPerPixel"
      :v-max-kph="angleMetrics.vMaxKph"
      @close="showTimeScale = false"
    />

    <!-- Semi-transparent arcs legend -->
    <ArcsLegend
      v-if="showArcsLegend && angleMetrics"
      :metrics="angleMetrics"
      :mode-colors="ui.controls.modeColors"
      :mode-curve-shapes="ui.controls.modeCurveShapes"
      :default-curve-shape="ui.controls.curveShape"
      @close="showArcsLegend = false"
    />

    <!-- Floating draggable/resizable current year badge -->
    <YearBadge
      v-if="showYearBadge && loadedSummary"
      :year="Math.round(ui.controls.year)"
      @close="showYearBadge = false"
    />

    <!-- Visual 2D vertical cross-section between 2 picked cities -->
    <CrossSection2D
      v-if="crossSectionData"
      :section="crossSectionData"
      @reset-pick="resetCrossSectionPick"
      @close="toggleCrossSectionMode"
    />

    <!-- Right-side vertical projection bar (0% top = start, 100% bottom = end) -->
    <aside class="sw-projbar" aria-label="Projection Blend">
      <select
        data-testid="projection-start-select"
        aria-label="Top Projection (0%)"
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

      <div class="sw-proj-track">
        <span class="sw-proj-pct">{{ ui.controls.projectionPercent }}%</span>
        <input
          type="range"
          class="sw-proj-slider"
          data-testid="projection-blend-slider"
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
      </div>

      <select
        data-testid="projection-end-select"
        aria-label="Bottom Projection (100%)"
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
    </aside>

    <main class="sw-viewport-wrap">
      <canvas
        ref="viewportRef"
        class="sw-viewport"
        data-testid="viewport-canvas"
        @pointerdown="onViewportPointerDown"
        @pointerup="onViewportPointerUp"
      />
      <div v-if="ui.hoveredCity" class="sw-tooltip" data-testid="hover-tooltip">
        {{ ui.hoveredCity.name }} (#{{ ui.hoveredCity.cityCode }})
      </div>
    </main>
  </div>
</template>

<style>
html,
body,
#app {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #0f172a;
}
.sw-diagnostics-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
}
.sw-diagnostics-head h3 {
  margin: 0;
  font-size: 0.85rem;
}
.sw-modes-panel {
  border-top: 1px solid #1e293b;
  padding-top: 0.5rem;
  margin-top: 0.25rem;
}
.sw-modes-panel h3 {
  margin: 0 0 0.25rem;
  font-size: 0.85rem;
  color: #94a3b8;
}
.sw-modes-globals {
  margin: 0 0 0.4rem;
  font-size: 0.78rem;
  color: #cbd5e1;
}
.sw-modes-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
.sw-modes-list li {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.78rem;
}
.sw-modes-list li.is-inactive {
  opacity: 0.55;
}
.sw-mode-color {
  width: 24px;
  height: 20px;
  padding: 0;
  border: 1px solid #334155;
  background: transparent;
  cursor: pointer;
}
</style>

<style scoped>
.sw-shell {
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: #0f172a;
  color: #e2e8f0;
}
.sw-topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 44px;
  z-index: 20;
  padding: 0 0.75rem;
  display: flex;
  align-items: center;
  gap: 1rem;
  background: rgba(15, 23, 42, 0.9);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid #1e293b;
}
.sw-brand {
  font-size: 0.95rem;
  margin: 0;
  white-space: nowrap;
}
.sw-timebar {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.sw-year-slider {
  flex: 1;
}
.sw-year-bound {
  font-size: 0.75rem;
  color: #94a3b8;
}
.sw-year-current {
  font-size: 0.85rem;
  font-weight: 700;
  padding: 0.15rem 0.5rem;
  border-radius: 4px;
  background: #1e293b;
  color: #38bdf8;
}
.sw-year-play-btn {
  padding: 0.15rem 0.45rem;
  border-radius: 4px;
  border: 1px solid #334155;
  background: #1e293b;
  color: #e2e8f0;
  cursor: pointer;
  font-size: 0.8rem;
  line-height: 1.2;
}
.sw-year-play-btn:hover:not(:disabled) {
  background: #334155;
}
.sw-year-play-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.sw-year-speed-select {
  padding: 0.12rem 0.3rem;
  border-radius: 4px;
  border: 1px solid #334155;
  background: #1e293b;
  color: #e2e8f0;
  font-size: 0.75rem;
}
.sw-left-dock {
  position: absolute;
  top: 52px;
  left: 0.75rem;
  bottom: 0.75rem;
  z-index: 20;
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  pointer-events: none;
}
.sw-tab-rail {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  pointer-events: auto;
}
.sw-tab-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0;
  width: 42px;
  height: 40px;
  padding: 0;
  overflow: hidden;
  white-space: nowrap;
  background: rgba(15, 23, 42, 0.9);
  color: #cbd5e1;
  border: 1px solid #1e293b;
  border-radius: 8px;
  cursor: pointer;
  transition: width 160ms ease, border-color 160ms ease, background 160ms ease, padding 160ms ease;
}
.sw-tab-btn:hover,
.sw-tab-btn:focus-visible {
  justify-content: flex-start;
  gap: 0.55rem;
  padding: 0 0.65rem;
  width: 158px;
  border-color: #38bdf8;
  color: #f8fafc;
}
.sw-tab-btn.is-active {
  border-color: #38bdf8;
  background: rgba(30, 41, 59, 0.96);
  color: #38bdf8;
}
.sw-tab-icon {
  font-size: 1rem;
  flex-shrink: 0;
}
.sw-tab-label {
  font-size: 0.82rem;
  font-weight: 600;
  opacity: 0;
  max-width: 0;
  overflow: hidden;
  transition: opacity 120ms ease, max-width 160ms ease;
}
.sw-tab-btn:hover .sw-tab-label,
.sw-tab-btn:focus-visible .sw-tab-label {
  opacity: 1;
  max-width: 120px;
}
.sw-drawer {
  pointer-events: auto;
  width: 300px;
  max-height: 100%;
  overflow-y: auto;
  padding: 0.75rem;
  background: rgba(15, 23, 42, 0.9);
  backdrop-filter: blur(8px);
  border: 1px solid #1e293b;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.sw-projbar {
  position: absolute;
  top: 52px;
  right: 0.75rem;
  bottom: 0.75rem;
  z-index: 20;
  width: 132px;
  padding: 0.4rem 0.25rem;
  background: transparent;
  border: none;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: space-between;
  gap: 0.5rem;
}
.sw-projbar select {
  pointer-events: auto;
  font-size: 0.78rem;
  width: 100%;
  background: rgba(15, 23, 42, 0.88);
  color: #f8fafc;
  border: 1px solid #334155;
  border-radius: 6px;
  padding: 0.25rem 0.35rem;
}
.sw-proj-track {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  min-height: 0;
}
.sw-proj-pct {
  font-size: 0.75rem;
  color: #0f172a;
  background: rgba(226, 232, 240, 0.85);
  border: 1px solid #94a3b8;
  border-radius: 4px;
  padding: 0.1rem 0.4rem;
  font-weight: 700;
}
.sw-proj-slider {
  pointer-events: auto;
  writing-mode: vertical-lr;
  direction: ltr;
  flex: 1;
  margin: 0;
  width: 14px;
  cursor: ns-resize;
  accent-color: #0284c7;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid #334155;
  border-radius: 999px;
  padding: 2px;
}
.sw-header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.sw-doc-link {
  font-size: 0.75rem;
  color: #38bdf8;
  text-decoration: none;
}
.sw-doc-link:hover {
  text-decoration: underline;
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
  position: absolute;
  inset: 0;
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
  top: 56px;
  right: 152px;
  z-index: 15;
  background: rgba(15, 23, 42, 0.9);
  padding: 0.4rem 0.75rem;
  border-radius: 4px;
  border: 1px solid #334155;
  pointer-events: none;
}
.sw-diagnostics-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
}
.sw-diagnostics-head h3 {
  margin: 0;
  font-size: 0.85rem;
}
.sw-modes-panel {
  border-top: 1px solid #1e293b;
  padding-top: 0.5rem;
  margin-top: 0.25rem;
}
.sw-modes-panel h3 {
  margin: 0 0 0.25rem;
  font-size: 0.85rem;
  color: #94a3b8;
}
.sw-modes-globals {
  margin: 0 0 0.4rem;
  font-size: 0.78rem;
  color: #cbd5e1;
}
.sw-modes-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
.sw-modes-list li {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.78rem;
}
.sw-modes-list li.is-inactive {
  opacity: 0.55;
}
.sw-mode-color {
  width: 24px;
  height: 20px;
  padding: 0;
  border: 1px solid #334155;
  background: transparent;
  cursor: pointer;
}
</style>
