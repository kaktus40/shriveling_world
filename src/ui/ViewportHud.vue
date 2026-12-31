<script setup lang="ts">
import { PROJECTION_IDS } from "../geometry/projections.js";
import AngleProtractor from "./AngleProtractor.vue";
import ArcsLegend from "./ArcsLegend.vue";
import CrossSection2D from "./CrossSection2D.vue";
import type { CrossSection2DResult } from "./cross-section.js";
import type { ProjectionKind, UiControlsState } from "./shell-state.js";
import TimeSpaceScale from "./TimeSpaceScale.vue";
import type { YearAngleMetrics } from "./viewport-runtime.js";
import YearBadge from "./YearBadge.vue";

defineProps<{
  controls: UiControlsState;
  angleMetrics: YearAngleMetrics | null;
  metersPerPixel: number;
  hasLoadedDataset: boolean;
  showAngleProtractor: boolean;
  showTimeScale: boolean;
  showArcsLegend: boolean;
  showYearBadge: boolean;
  crossSectionData: CrossSection2DResult | null;
}>();

const emit = defineEmits<{
  updateControls: [patch: Partial<UiControlsState>];
  "update:showAngleProtractor": [value: boolean];
  "update:showTimeScale": [value: boolean];
  "update:showArcsLegend": [value: boolean];
  "update:showYearBadge": [value: boolean];
  resetCrossSectionPick: [];
  toggleCrossSectionMode: [];
}>();
</script>

<template>
  <!-- Historical draggable/rotatable/scalable cone angle protractor -->
  <AngleProtractor
    v-if="showAngleProtractor && angleMetrics"
    :metrics="angleMetrics"
    @close="emit('update:showAngleProtractor', false)"
  />

  <!-- Draggable/rotatable zoom-reactive time-space scale -->
  <TimeSpaceScale
    v-if="showTimeScale && angleMetrics"
    :meters-per-pixel="metersPerPixel"
    :v-max-kph="angleMetrics.vMaxKph"
    @close="emit('update:showTimeScale', false)"
  />

  <!-- Semi-transparent arcs legend -->
  <ArcsLegend
    v-if="showArcsLegend && angleMetrics"
    :metrics="angleMetrics"
    :mode-colors="controls.modeColors"
    :mode-curve-shapes="controls.modeCurveShapes"
    :default-curve-shape="controls.curveShape"
    @close="emit('update:showArcsLegend', false)"
  />

  <!-- Floating draggable/resizable current year badge -->
  <YearBadge
    v-if="showYearBadge && hasLoadedDataset"
    :year="Math.round(controls.year)"
    @close="emit('update:showYearBadge', false)"
  />

  <!-- Visual 2D vertical cross-section between 2 picked cities -->
  <CrossSection2D
    v-if="crossSectionData"
    :section="crossSectionData"
    @reset-pick="emit('resetCrossSectionPick')"
    @close="emit('toggleCrossSectionMode')"
  />

  <!-- Right-side vertical projection bar (0% top = start, 100% bottom = end) -->
  <aside class="sw-projbar" aria-label="Projection Blend">
    <select
      data-testid="projection-start-select"
      aria-label="Top Projection (0%)"
      :value="controls.projectionStart"
      @change="
        emit('updateControls', {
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
      <span class="sw-proj-pct">{{ controls.projectionPercent }}%</span>
      <input
        type="range"
        class="sw-proj-slider"
        data-testid="projection-blend-slider"
        min="0"
        max="100"
        :value="controls.projectionPercent"
        @input="
          emit('updateControls', {
            projectionPercent: Number(($event.target as HTMLInputElement).value),
          })
        "
      />
    </div>

    <select
      data-testid="projection-end-select"
      aria-label="Bottom Projection (100%)"
      :value="controls.projectionEnd"
      @change="
        emit('updateControls', {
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
</template>
