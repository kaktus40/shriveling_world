<script setup lang="ts">
defineProps<{
  hasDataset: boolean;
  hasDiagnostics: boolean;
  exportWithCountries: boolean;
  pngScaleFactor: 1 | 2 | 4;
  pngIncludeOverlays: boolean;
  pngIncludeAttribution: boolean;
  webmSupported: boolean;
  isRecordingWebm: boolean;
  presetStatus: string;
}>();

const emit = defineEmits<{
  (e: "update:exportWithCountries", v: boolean): void;
  (e: "update:pngScaleFactor", v: 1 | 2 | 4): void;
  (e: "update:pngIncludeOverlays", v: boolean): void;
  (e: "update:pngIncludeAttribution", v: boolean): void;
  (e: "export-glb"): void;
  (e: "export-obj"): void;
  (e: "export-diagnostics"): void;
  (e: "export-png"): void;
  (e: "export-webm"): void;
  (e: "export-preset"): void;
  (e: "import-preset", ev: Event): void;
}>();
</script>

<template>
  <label class="sw-export-check">
    <input
      type="checkbox"
      :checked="exportWithCountries"
      @change="emit('update:exportWithCountries', ($event.target as HTMLInputElement).checked)"
    />
    Export with countries
  </label>
  <button
    type="button"
    data-testid="export-glb-btn"
    :disabled="!hasDataset"
    @click="emit('export-glb')"
  >
    Export GLB (Blender)
  </button>
  <button
    type="button"
    data-testid="export-obj-btn"
    :disabled="!hasDataset"
    @click="emit('export-obj')"
  >
    Export OBJ (scene.zip)
  </button>
  <button
    type="button"
    data-testid="export-validation-report-btn"
    :disabled="!hasDiagnostics && !hasDataset"
    @click="emit('export-diagnostics')"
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
      @change="emit('update:pngScaleFactor', Number(($event.target as HTMLSelectElement).value) as 1 | 2 | 4)"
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
      :checked="pngIncludeOverlays"
      @change="emit('update:pngIncludeOverlays', ($event.target as HTMLInputElement).checked)"
    />
    Include floating HUD boxes
  </label>
  <label class="sw-export-check">
    <input
      type="checkbox"
      data-testid="export-png-attribution"
      :checked="pngIncludeAttribution"
      @change="emit('update:pngIncludeAttribution', ($event.target as HTMLInputElement).checked)"
    />
    Include CC-BY attribution
  </label>
  <button
    type="button"
    data-testid="export-png-btn"
    :disabled="!hasDataset"
    @click="emit('export-png')"
  >
    Export Image (.png)
  </button>
  <button
    type="button"
    data-testid="export-webm-btn"
    :disabled="!hasDataset || !webmSupported || isRecordingWebm"
    @click="emit('export-webm')"
  >
    {{ isRecordingWebm ? "Recording WebM..." : "Export Timeline (.webm)" }}
  </button>

  <hr />
  <h3>Article Preset (.json)</h3>
  <button
    type="button"
    data-testid="export-preset-btn"
    :disabled="!hasDataset"
    @click="emit('export-preset')"
  >
    Save Article Preset (.json)
  </button>
  <label>
    Load Article Preset (.json)
    <input
      type="file"
      accept=".json,application/json"
      data-testid="import-preset-input"
      @change="emit('import-preset', $event)"
    />
  </label>
  <p v-if="presetStatus" class="sw-hint" data-testid="preset-status">
    {{ presetStatus }}
  </p>
</template>
