<script setup lang="ts">
import type { ConeRestrictionMode } from "../contracts/index.js";
import {
  type ConeShapeMode,
  type CorridorProfileMode,
  type UiControlsState,
  VALID_CONE_SECTOR_COUNTS,
} from "./shell-state.js";

defineProps<{
  controls: UiControlsState;
  neighborLimit: number;
  showAngleProtractor: boolean;
  showTimeScale: boolean;
  showArcsLegend: boolean;
  showYearBadge: boolean;
}>();

const emit = defineEmits<{
  updateControls: [patch: Partial<UiControlsState>];
  "update:showAngleProtractor": [value: boolean];
  "update:showTimeScale": [value: boolean];
  "update:showArcsLegend": [value: boolean];
  "update:showYearBadge": [value: boolean];
}>();
</script>

<template>
  <h2>Cones &amp; Borders</h2>
  <label>
    Cone Geometry
    <select
      data-testid="cone-shape-select"
      :value="controls.coneShapeMode"
      @change="
        emit('updateControls', {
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

  <label v-if="controls.coneShapeMode === 'deformed'">
    Saddle Profile
    <select
      data-testid="corridor-profile-select"
      :value="controls.corridorProfileMode"
      @change="
        emit('updateControls', {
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

  <label v-if="controls.coneShapeMode === 'deformed'">
    Saddle Width ({{ controls.saddleWidthKm }} km)
    <input
      type="range"
      data-testid="saddle-width-slider"
      min="20"
      max="250"
      step="5"
      :value="controls.saddleWidthKm"
      @input="
        emit('updateControls', {
          saddleWidthKm: Number(($event.target as HTMLInputElement).value),
        })
      "
    />
  </label>

  <label>
    Cone Restriction
    <select
      data-testid="cone-restriction-select"
      :value="controls.coneRestrictionMode"
      @change="
        emit('updateControls', {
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

  <label
    title="Angular sectors for KNN neighbor intersection grouping (does not change cone facet resolution)"
  >
    KNN Neighbor Sectors
    <select
      data-testid="cone-sector-select"
      :value="controls.coneSectorCount"
      @change="
        emit('updateControls', {
          coneSectorCount: Number(($event.target as HTMLSelectElement).value),
        })
      "
    >
      <option v-for="s in VALID_CONE_SECTOR_COUNTS" :key="s" :value="s">
        {{ s }}
      </option>
    </select>
  </label>

  <label
    title="Number of radial facets per cone (12 to 360; higher values eliminate seam gaps)"
  >
    Cone Facets ({{ controls.coneFacetCount }})
    <input
      type="range"
      min="12"
      max="360"
      step="12"
      :value="controls.coneFacetCount"
      @input="
        emit('updateControls', {
          coneFacetCount: Number(($event.target as HTMLInputElement).value),
        })
      "
    />
  </label>

  <label>
    Neighbors (k = {{ controls.kSelectedNeighbor }})
    <input
      type="range"
      data-testid="k-neighbor-slider"
      min="0"
      :max="neighborLimit"
      :value="controls.kSelectedNeighbor"
      @input="
        emit('updateControls', {
          kSelectedNeighbor: Number(($event.target as HTMLInputElement).value),
        })
      "
    />
  </label>

  <label>
    Country Extrusion ({{ controls.countryExtrusion }}% R)
    <input
      type="range"
      data-testid="country-extrusion-slider"
      min="0"
      max="90"
      step="1"
      :value="controls.countryExtrusion"
      @input="
        emit('updateControls', {
          countryExtrusion: Number(($event.target as HTMLInputElement).value),
        })
      "
    />
  </label>

  <label>
    Depth Scale (zCoeff = {{ controls.zCoeff.toFixed(2) }})
    <input
      type="range"
      data-testid="z-coeff-slider"
      min="0.05"
      max="10"
      step="0.05"
      :value="controls.zCoeff"
      @input="
        emit('updateControls', {
          zCoeff: Number(($event.target as HTMLInputElement).value),
        })
      "
    />
  </label>

  <label class="sw-export-check">
    <input
      type="checkbox"
      data-testid="cone-texture-toggle"
      :checked="controls.useConeTexture"
      @change="
        emit('updateControls', {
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
      :value="controls.coneColor"
      @input="
        emit('updateControls', {
          coneColor: ($event.target as HTMLInputElement).value,
          useConeTexture: false,
        })
      "
    />
  </label>
  <label>
    Cone opacity ({{ Math.round(controls.coneOpacity * 100) }}%)
    <input
      type="range"
      min="0.2"
      max="1"
      step="0.05"
      data-testid="cone-opacity-slider"
      :value="controls.coneOpacity"
      @input="
        emit('updateControls', {
          coneOpacity: Number(($event.target as HTMLInputElement).value),
        })
      "
    />
  </label>
  <label>
    Shrivel ↔ Anamorphosis ({{ controls.anamorphosisPercent }}%)
    <input
      type="range"
      min="0"
      max="100"
      step="5"
      data-testid="anamorphosis-slider"
      :value="controls.anamorphosisPercent"
      @input="
        emit('updateControls', {
          anamorphosisPercent: Number(
            ($event.target as HTMLInputElement).value,
          ),
        })
      "
    />
  </label>
  <label class="sw-export-check">
    <input
      type="checkbox"
      data-testid="saddle-texture-toggle"
      :checked="controls.useSaddleTexture"
      @change="
        emit('updateControls', {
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
      :value="controls.saddleColor"
      @input="
        emit('updateControls', {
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
      :checked="showAngleProtractor"
      @change="
        emit(
          'update:showAngleProtractor',
          ($event.target as HTMLInputElement).checked,
        )
      "
    />
    Angle measurement tool
  </label>
  <label class="sw-export-check">
    <input
      type="checkbox"
      data-testid="time-scale-toggle"
      :checked="showTimeScale"
      @change="
        emit('update:showTimeScale', ($event.target as HTMLInputElement).checked)
      "
    />
    Time-space scale
  </label>
  <label class="sw-export-check">
    <input
      type="checkbox"
      data-testid="arcs-legend-toggle"
      :checked="showArcsLegend"
      @change="
        emit(
          'update:showArcsLegend',
          ($event.target as HTMLInputElement).checked,
        )
      "
    />
    Arcs legend
  </label>
  <label class="sw-export-check">
    <input
      type="checkbox"
      data-testid="year-badge-toggle"
      :checked="showYearBadge"
      @change="
        emit('update:showYearBadge', ($event.target as HTMLInputElement).checked)
      "
    />
    Year overlay
  </label>
  <div class="sw-modes-panel">
    <h3>Navigation &amp; Light</h3>
    <label>
      Camera view
      <select
        data-testid="camera-mode-select"
        :value="controls.cameraMode"
        @change="
          emit('updateControls', {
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
        :checked="controls.autoFitScreen"
        @change="
          emit('updateControls', {
            autoFitScreen: ($event.target as HTMLInputElement).checked,
          })
        "
      />
      Keep geometries in screen
    </label>
    <label>
      Ambient Light ({{ controls.lightAmbient.toFixed(2) }})
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        :value="controls.lightAmbient"
        @input="
          emit('updateControls', {
            lightAmbient: Number(($event.target as HTMLInputElement).value),
          })
        "
      />
    </label>
    <label>
      Relief Light ({{ controls.lightIntensity.toFixed(2) }})
      <input
        type="range"
        min="0"
        max="1.5"
        step="0.05"
        :value="controls.lightIntensity"
        @input="
          emit('updateControls', {
            lightIntensity: Number(($event.target as HTMLInputElement).value),
          })
        "
      />
    </label>
    <label>
      Light Angle ({{ Math.round(controls.lightAzimuthDeg) }}°)
      <input
        type="range"
        min="0"
        max="360"
        step="5"
        :value="controls.lightAzimuthDeg"
        @input="
          emit('updateControls', {
            lightAzimuthDeg: Number(($event.target as HTMLInputElement).value),
          })
        "
      />
    </label>
  </div>
</template>
