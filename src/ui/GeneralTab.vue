<script setup lang="ts">
import type { ComputeProfile, SceneRendererKind } from "../contracts/index.js";
import type { LoadedSummaryMeta } from "./app-export-actions.js";
import type { GroupedCsvDiagnostics } from "./shell-state.js";

defineProps<{
  appVersion: string;
  appCommit: string;
  appBuildDate: string;
  availableDatasets: readonly string[];
  selectedDatasetId: string;
  selectedProfile: ComputeProfile;
  selectedRenderer: SceneRendererKind;
  loadedSummary: LoadedSummaryMeta | null;
  diagnostics: readonly GroupedCsvDiagnostics[];
}>();

const emit = defineEmits<{
  "update:datasetId": [id: string];
  "update:profile": [profile: ComputeProfile];
  "update:renderer": [renderer: SceneRendererKind];
  loadDataset: [];
  csvFilesSelected: [ev: Event];
  exportDiagnosticsReport: [];
}>();
</script>

<template>
  <h2>Dataset &amp; Engine</h2>
  <p class="sw-hint" data-testid="app-version">
    Version {{ appVersion }} ({{ appCommit }}<template v-if="appBuildDate"> · {{ appBuildDate }} UTC</template>)
  </p>
  <label>
    Dataset
    <select
      data-testid="dataset-select"
      :value="selectedDatasetId"
      @change="emit('update:datasetId', ($event.target as HTMLSelectElement).value)"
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
      :value="selectedProfile"
      @change="
        emit(
          'update:profile',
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
      :value="selectedRenderer"
      @change="
        emit(
          'update:renderer',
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
    @click="emit('loadDataset')"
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
      @change="emit('csvFilesSelected', $event)"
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
    v-if="diagnostics.length > 0"
    class="sw-diagnostics"
    data-testid="diagnostics-panel"
  >
    <div class="sw-diagnostics-head">
      <h3>Diagnostics</h3>
      <button
        type="button"
        data-testid="export-diagnostics-btn"
        @click="emit('exportDiagnosticsReport')"
      >
        Export Report (.txt)
      </button>
    </div>
    <div v-for="group in diagnostics" :key="group.file">
      <strong>{{ group.file }} ({{ group.issues.length }})</strong>
      <ul>
        <li v-for="(issue, idx) in group.issues.slice(0, 30)" :key="idx">
          L{{ issue.line ?? "?" }} {{ issue.column ?? "" }}:
          {{ issue.message }} ({{ issue.value ?? "" }})
        </li>
        <li v-if="group.issues.length > 30">
          … +{{ group.issues.length - 30 }} more (export .txt for full list)
        </li>
      </ul>
    </div>
  </div>
</template>
