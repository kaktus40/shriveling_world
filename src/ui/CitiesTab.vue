<script setup lang="ts">
import type { CityQueryResultItem } from "../workers/query-worker.js";
import type { LoadedSummaryMeta } from "./app-export-actions.js";

defineProps<{
  queryText: string;
  queryResults: readonly CityQueryResultItem[];
  selectedCityCode: number | null;
  year: number;
  cameraFocusCount: number;
  loadedSummary: LoadedSummaryMeta | null;
  crossSectionPickActive: boolean;
  crossSectionCityA: { cityIndex: number; cityName: string } | null;
  crossSectionCityB: { cityIndex: number; cityName: string } | null;
}>();

const emit = defineEmits<{
  queryInput: [value: string];
  selectCity: [cityCode: number];
  focusCamera: [];
  toggleCrossSectionMode: [];
}>();
</script>

<template>
  <h2>Search &amp; Inspection</h2>
  <label>
    Search cities
    <input
      type="search"
      data-testid="query-input"
      :value="queryText"
      placeholder="City or country..."
      @input="emit('queryInput', ($event.target as HTMLInputElement).value)"
    />
  </label>

  <ul v-if="queryResults.length > 0" class="sw-results">
    <li v-for="item in queryResults.slice(0, 8)" :key="item.cityCode">
      <button
        type="button"
        data-testid="query-result-item"
        @click="emit('selectCity', item.cityCode)"
      >
        {{ item.cityName }} (#{{ item.cityCode }}) —
        {{ item.activeEdgeCount }} edges
      </button>
    </li>
  </ul>

  <p v-if="selectedCityCode !== null" data-testid="selected-city">
    Selected City: #{{ selectedCityCode }} ({{ year }})
  </p>
  <p v-else>No city selected</p>
  <div class="sw-focus-row">
    <button
      type="button"
      data-testid="focus-camera-btn"
      :disabled="selectedCityCode === null"
      @click="emit('focusCamera')"
    >
      Focus Camera
    </button>
    <span data-testid="camera-focus-count">{{ cameraFocusCount }}</span>
  </div>
  <hr />
  <div class="sw-modes-panel">
    <h3>2D Cross-Section</h3>
    <button
      type="button"
      data-testid="cross-section-toggle"
      :disabled="!loadedSummary"
      @click="emit('toggleCrossSectionMode')"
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
</template>
