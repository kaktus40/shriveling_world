<script setup lang="ts">
import {
  type CurveShapeMode,
  getDefaultModeColor,
  type LayerVisibilityState,
  type ModeArcElevation,
  type ModeCurveShape,
  type UiControlsState,
} from "./shell-state.js";
import type { YearAngleMetrics } from "./viewport-runtime.js";

defineProps<{
  controls: UiControlsState;
  angleMetrics: YearAngleMetrics | null;
}>();

const emit = defineEmits<{
  updateControls: [patch: Partial<UiControlsState>];
  toggleLayer: [layer: keyof LayerVisibilityState, visible: boolean];
}>();
</script>

<template>
  <h2>Layers &amp; Arcs</h2>
  <div class="sw-layers">
    <label v-for="(visible, key) in controls.visibility" :key="key">
      <input
        type="checkbox"
        :checked="visible"
        @change="
          emit('toggleLayer', key, ($event.target as HTMLInputElement).checked)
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
      :value="controls.curveShape"
      @change="
        emit('updateControls', {
          curveShape: ($event.target as HTMLSelectElement)
            .value as CurveShapeMode,
        })
      "
    >
      <option value="smooth">Smooth (Bezier)</option>
      <option value="broken">Broken (2-segment)</option>
    </select>
  </label>
  <label v-if="controls.curveShape === 'smooth'">
    Bezier Anchor Points ({{ controls.curvePointsPerCurve }})
    <div style="display: flex; gap: 6px; align-items: center;">
      <input
        type="range"
        data-testid="curve-points-slider"
        min="6"
        max="64"
        step="2"
        :value="controls.curvePointsPerCurve"
        @input="
          emit('updateControls', {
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
        :value="controls.curvePointsPerCurve"
        @change="
          emit('updateControls', {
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
      :checked="controls.showTerrestrialArcs"
      @change="
        emit('updateControls', {
          showTerrestrialArcs: ($event.target as HTMLInputElement).checked,
        })
      "
    />
    Terrestrial arcs (Train/HST/Highway)
  </label>
  <label>
    Arc Thickness ({{ controls.arcThickness }} ·
    {{
      controls.arcThickness > 1
        ? `${controls.arcThickness * 100} m radius`
        : "1 px"
    }})
    <div style="display: flex; gap: 6px; align-items: center;">
      <input
        type="range"
        data-testid="arc-thickness-slider"
        min="1"
        max="50"
        step="1"
        :value="controls.arcThickness"
        @input="
          emit('updateControls', {
            arcThickness: Number(($event.target as HTMLInputElement).value),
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
        :value="controls.arcThickness"
        @change="
          emit('updateControls', {
            arcThickness: Number(($event.target as HTMLInputElement).value),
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
      SMax: <strong>{{ Math.round(angleMetrics.vMaxKph) }} km/h</strong> ·
      SRoad:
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
          <small>({{ m.terrestrial ? "cones" : "curves" }})</small>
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
          :value="controls.modeCurveShapes[m.code] ?? controls.curveShape"
          @change="
            emit('updateControls', {
              modeCurveShapes: {
                ...controls.modeCurveShapes,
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
          >
            Ignore
          </option>
        </select>
        <select
          v-if="m.terrestrial && !m.isRoad"
          class="sw-mode-shape"
          :data-testid="`mode-elev-${m.code}`"
          title="Draw terrestrial arc below or above the city plane"
          :value="controls.modeArcElevations[m.code] ?? 'below'"
          @change="
            emit('updateControls', {
              modeArcElevations: {
                ...controls.modeArcElevations,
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
            controls.modeColors[m.code] ??
            getDefaultModeColor(m.code, m.terrestrial, m.isRoad)
          "
          @input="
            emit('updateControls', {
              modeColors: {
                ...controls.modeColors,
                [m.code]: ($event.target as HTMLInputElement).value,
              },
            })
          "
        />
      </li>
    </ul>
  </div>
</template>
