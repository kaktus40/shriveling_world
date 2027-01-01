<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import type {
  ComputeProfile,
  DagSnapshot,
  SceneRendererKind,
} from "./contracts/index.js";
import {
  checkLatestVersionAndReload,
  createAppDatasetLoader,
  fetchInitialDagSnapshot,
} from "./ui/app-dataset-loader.js";
import { createAppExportActions } from "./ui/app-export-actions.js";
import CitiesTab from "./ui/CitiesTab.vue";
import ConesTab from "./ui/ConesTab.vue";
import type { CrossSection2DResult } from "./ui/cross-section.js";
import ExportPanel from "./ui/ExportPanel.vue";
import GeneralTab from "./ui/GeneralTab.vue";
import LayersTab from "./ui/LayersTab.vue";
import PipelineDagTab from "./ui/PipelineDagTab.vue";
import { createUiShellStore } from "./ui/shell-state.js";
import ViewportHud from "./ui/ViewportHud.vue";
import type {
  ViewportRuntime,
  YearAngleMetrics,
} from "./ui/viewport-runtime.js";
import { selectSupportedWebmMimeType } from "./ui/webm-exporter.js";
import {
  advanceAnimationYearFloat,
  YEAR_ANIMATION_SPEEDS,
  type YearAnimationSpeed,
} from "./ui/year-animation.js";
import type { CityQueryResultItem } from "./workers/query-worker.js";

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
const dagSnapshot = ref<DagSnapshot | null>(null);
async function refreshDagSnapshot(): Promise<void> {
  dagSnapshot.value = viewportRuntime
    ? ((await viewportRuntime.getDagSnapshotAsync()) ??
      viewportRuntime.getDagSnapshot() ??
      null)
    : await fetchInitialDagSnapshot(ui.selectedProfile);
}
watch(
  () => ui.controls.activeVariants,
  () => {
    void refreshDagSnapshot();
  },
  { deep: true },
);
const tsdocUrl = `${import.meta.env.BASE_URL ?? "/"}docs/index.html`;

type TabId = "general" | "pipeline" | "cones" | "layers" | "cities" | "export";
const MENU_TABS: readonly { id: TabId; icon: string; label: string }[] = [
  { id: "general", icon: "⚙", label: "General" },
  { id: "pipeline", icon: "🔀", label: "Pipeline / DAG" },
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
watch(datasetVersion, () => {
  void refreshDagSnapshot();
});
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
  if (id === "pipeline" && !loadedSummary.value) return;
  activeTab.value = activeTab.value === id ? null : id;
  if (activeTab.value === "pipeline") {
    void refreshDagSnapshot();
  }
}

let viewportRuntime: ViewportRuntime | null = null;

const {
  loadDatasetsManifest,
  onLoadDataset,
  onCsvFilesSelected,
  searchQuery,
  dispose: disposeDatasetLoader,
} = createAppDatasetLoader({
  store,
  viewportRef,
  availableDatasets,
  filesByDataset,
  loadedSummary,
  queryText,
  queryResults,
  datasetVersion,
  crossSectionCityA,
  crossSectionCityB,
  stopYearPlay,
  getViewportRuntime: () => viewportRuntime,
  setViewportRuntime: (rt) => {
    viewportRuntime = rt;
  },
});

function onQueryInput(value: string): void {
  queryText.value = value;
  searchQuery(value, ui.controls.year);
}

function onYearInput(year: number): void {
  store.updateControls({ year });
  if (loadedSummary.value) {
    searchQuery(queryText.value, Math.round(year));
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

const isRecordingWebm = ref(false);
const webmSupported = computed(() => selectSupportedWebmMimeType() !== null);
const {
  onExportWebm,
  onExportPng,
  onExportPreset,
  onImportPreset,
  onExportObj,
  onExportGlb,
  onExportDiagnosticsReport,
} = createAppExportActions({
  viewportRef,
  getViewportRuntime: () => viewportRuntime,
  loadedSummary,
  selectedDatasetId: () => ui.selectedDatasetId,
  controls: () => ui.controls,
  diagnostics: () => ui.diagnostics,
  availableDatasets,
  angleMetrics,
  metersPerPixel,
  yearPlaySpeed,
  isRecordingWebm,
  pngScaleFactor,
  pngIncludeOverlays,
  pngIncludeAttribution,
  exportWithCountries,
  showAngleProtractor,
  showTimeScale,
  showArcsLegend,
  showYearBadge,
  presetStatus,
  updateControls: (patch) => store.updateControls(patch),
  setDatasetId: (id) => store.setDatasetId(id),
  reloadDataset: onLoadDataset,
});

watch(
  () => ui.controls,
  () => {
    viewportRuntime?.renderControls(ui.controls);
  },
  { deep: true },
);

watch(
  () => ui.selectedCityCode,
  (next) => {
    viewportRuntime?.setSelectedCity(next);
  },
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
  void checkLatestVersionAndReload(appCommit);
  void loadDatasetsManifest();
});

onUnmounted(() => {
  stopYearPlay();
  viewportRuntime?.dispose();
  disposeDatasetLoader();
});
</script>

<template>
  <div class="sw-shell">
    <!-- Full-width top time bar -->
    <header class="sw-topbar" aria-label="Time & Status">
      <h1
        class="sw-brand"
        title="A Geographical Time-Space (GTS) model where all arcs length and shortest path length along surface between nearby cities are proportional to travel times"
      >
        Shriveling World
      </h1>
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
        <a
          class="sw-doc-link"
          :href="tsdocUrl"
          target="_blank"
          rel="noopener"
          title="Open Project Documentation Portal"
          >Docs</a
        >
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
          :disabled="tab.id === 'pipeline' && !loadedSummary"
          :title="
            tab.id === 'pipeline' && !loadedSummary
              ? 'Load a dataset first'
              : tab.label
          "
          :aria-expanded="activeTab === tab.id"
          @click="toggleTab(tab.id)"
        >
          <span class="sw-tab-icon" aria-hidden="true">{{ tab.icon }}</span>
          <span class="sw-tab-label">{{ tab.label }}</span>
        </button>
      </nav>

      <aside
        v-show="activeTab !== null && activeTab !== 'pipeline'"
        class="sw-drawer"
        aria-label="Controls"
      >
        <section v-show="activeTab === 'general'" class="sw-panel">
          <GeneralTab
            :app-version="appVersion"
            :app-commit="appCommit"
            :app-build-date="appBuildDate"
            :available-datasets="availableDatasets"
            :selected-dataset-id="ui.selectedDatasetId"
            :selected-profile="ui.selectedProfile"
            :selected-renderer="ui.selectedRenderer"
            :loaded-summary="loadedSummary"
            :diagnostics="ui.diagnostics"
            @update:dataset-id="store.setDatasetId($event)"
            @update:profile="store.setProfile($event)"
            @update:renderer="store.setRenderer($event)"
            @load-dataset="onLoadDataset"
            @csv-files-selected="onCsvFilesSelected"
            @export-diagnostics-report="onExportDiagnosticsReport"
          />
        </section>

        <section v-show="activeTab === 'cones'" class="sw-panel">
          <ConesTab
            :controls="ui.controls"
            :neighbor-limit="ui.limits.neighborLimit"
            :show-angle-protractor="showAngleProtractor"
            :show-time-scale="showTimeScale"
            :show-arcs-legend="showArcsLegend"
            :show-year-badge="showYearBadge"
            @update-controls="store.updateControls($event)"
            @update:show-angle-protractor="showAngleProtractor = $event"
            @update:show-time-scale="showTimeScale = $event"
            @update:show-arcs-legend="showArcsLegend = $event"
            @update:show-year-badge="showYearBadge = $event"
          />
        </section>

        <section v-show="activeTab === 'layers'" class="sw-panel">
          <LayersTab
            :controls="ui.controls"
            :angle-metrics="angleMetrics"
            @update-controls="store.updateControls($event)"
            @toggle-layer="toggleLayer"
          />
        </section>

        <section v-show="activeTab === 'cities'" class="sw-panel">
          <CitiesTab
            :query-text="queryText"
            :query-results="queryResults"
            :selected-city-code="ui.selectedCityCode"
            :year="ui.controls.year"
            :camera-focus-count="ui.cameraFocusCount"
            :loaded-summary="loadedSummary"
            :cross-section-pick-active="crossSectionPickActive"
            :cross-section-city-a="crossSectionCityA"
            :cross-section-city-b="crossSectionCityB"
            @query-input="onQueryInput"
            @select-city="store.selectCity($event)"
            @focus-camera="onFocusCamera"
            @toggle-cross-section-mode="toggleCrossSectionMode"
          />
        </section>

        <section v-show="activeTab === 'export'" class="sw-panel">
          <h2>Export Model</h2>
          <ExportPanel
            :has-dataset="Boolean(loadedSummary)"
            :has-diagnostics="ui.diagnostics.length > 0"
            v-model:export-with-countries="exportWithCountries"
            v-model:png-scale-factor="pngScaleFactor"
            v-model:png-include-overlays="pngIncludeOverlays"
            v-model:png-include-attribution="pngIncludeAttribution"
            :webm-supported="webmSupported"
            :is-recording-webm="isRecordingWebm"
            :preset-status="presetStatus"
            @export-glb="onExportGlb"
            @export-obj="onExportObj"
            @export-diagnostics="onExportDiagnosticsReport"
            @export-png="onExportPng"
            @export-webm="onExportWebm"
            @export-preset="onExportPreset"
            @import-preset="onImportPreset"
          />
        </section>
      </aside>
    </div>

    <ViewportHud
      :controls="ui.controls"
      :angle-metrics="angleMetrics"
      :meters-per-pixel="metersPerPixel"
      :has-loaded-dataset="Boolean(loadedSummary)"
      :show-angle-protractor="showAngleProtractor"
      :show-time-scale="showTimeScale"
      :show-arcs-legend="showArcsLegend"
      :show-year-badge="showYearBadge"
      :cross-section-data="crossSectionData"
      @update-controls="store.updateControls($event)"
      @update:show-angle-protractor="showAngleProtractor = $event"
      @update:show-time-scale="showTimeScale = $event"
      @update:show-arcs-legend="showArcsLegend = $event"
      @update:show-year-badge="showYearBadge = $event"
      @reset-cross-section-pick="resetCrossSectionPick"
      @toggle-cross-section-mode="toggleCrossSectionMode"
    />

    <PipelineDagTab
      v-if="activeTab === 'pipeline' && loadedSummary"
      :snapshot="dagSnapshot"
      :controls="ui.controls"
      @update-controls="store.updateControls($event)"
      @close="activeTab = null"
    />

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

<style src="./ui/app-shell-global.css"></style>
<style src="./ui/app-shell.css"></style>
