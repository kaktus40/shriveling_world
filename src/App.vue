<script setup lang="ts">
import { reactive, ref } from "vue";
import type {
  ComputeProfile,
  CurveRenderMode,
  SceneRendererKind,
} from "./contracts/index.js";
import {
  createUiShellStore,
  type ProjectionKind,
  VALID_CONE_SECTOR_COUNTS,
} from "./ui/shell-state.js";

const store = createUiShellStore();
const ui = reactive(store.state);
const availableDatasets = ref<string[]>(["19", "19_europe", "world"]);
const viewportRef = ref<HTMLCanvasElement | null>(null);

function onLoadDataset(): void {
  store.setLoadPhase("validating");
  // Browser worker + orchestrator execution plugs into explicit user load action.
  store.setLoadPhase("ready");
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
        <h2>Model &amp; Scene</h2>
        <label>
          Year ({{ ui.controls.year }})
          <input
            type="range"
            data-testid="year-slider"
            :min="ui.limits.firstYear"
            :max="ui.limits.lastYear"
            :value="ui.controls.year"
            @input="
              store.updateControls({
                year: Number(($event.target as HTMLInputElement).value),
              })
            "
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
            <option value="globe">Globe</option>
            <option value="equirectangular">Equirectangular</option>
          </select>
        </label>

        <label>
          Projection End
          <select
            :value="ui.controls.projectionEnd"
            @change="
              store.updateControls({
                projectionEnd: ($event.target as HTMLSelectElement)
                  .value as ProjectionKind,
              })
            "
          >
            <option value="globe">Globe</option>
            <option value="equirectangular">Equirectangular</option>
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

      <section class="sw-panel">
        <h2>Inspection</h2>
        <p v-if="ui.selectedCityCode !== null">
          Selected City: #{{ ui.selectedCityCode }} ({{ ui.controls.year }})
        </p>
        <p v-else>No city selected</p>
        <button
          type="button"
          data-testid="focus-camera-btn"
          :disabled="ui.selectedCityCode === null"
          @click="store.focusSelectedCity()"
        >
          Focus Camera
        </button>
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
