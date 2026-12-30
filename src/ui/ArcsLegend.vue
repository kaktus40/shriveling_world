<script setup lang="ts">
import { computed, ref } from "vue";
import { getDefaultModeColor, type ModeCurveShape } from "./shell-state.js";
import type { YearAngleMetrics } from "./viewport-runtime.js";

const offsetX = ref(0);
const offsetY = ref(0);

function startDrag(ev: PointerEvent): void {
  if (ev.button !== 0) return;
  ev.preventDefault();
  const startX = ev.clientX - offsetX.value;
  const startY = ev.clientY - offsetY.value;
  const onMove = (moveEv: PointerEvent) => {
    offsetX.value = moveEv.clientX - startX;
    offsetY.value = moveEv.clientY - startY;
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

const props = defineProps<{
  metrics: YearAngleMetrics;
  modeColors: Readonly<Record<number, string>>;
  modeCurveShapes: Readonly<Record<number, ModeCurveShape>>;
  defaultCurveShape: "smooth" | "broken";
}>();

const emit = defineEmits<{
  close: [];
}>();

const visibleModes = computed(() =>
  props.metrics.modeSpeeds
    .filter(
      (m) =>
        m.active &&
        m.speedKph !== null &&
        (props.modeCurveShapes[m.code] ?? props.defaultCurveShape) !== "ignore",
    )
    .map((m) => ({
      code: m.code,
      name: m.name,
      speedKph: Math.round(m.speedKph as number),
      color:
        props.modeColors[m.code] ??
        getDefaultModeColor(m.code, m.terrestrial, m.isRoad),
    }))
    .sort((a, b) => b.speedKph - a.speedKph),
);
</script>

<template>
  <aside
    v-if="visibleModes.length > 0"
    class="sw-arcs-legend"
    data-testid="arcs-legend"
    :style="{ transform: `translate(${offsetX}px, ${offsetY}px)` }"
    @pointerdown="startDrag"
  >
    <div class="sw-legend-header">
      <span class="sw-legend-title">Arcs ({{ metrics.year }})</span>
      <button
        type="button"
        class="sw-legend-close"
        title="Hide legend"
        @pointerdown.stop
        @click="emit('close')"
      >
        ✕
      </button>
    </div>
    <ul class="sw-legend-list">
      <li v-for="item in visibleModes" :key="item.code" class="sw-legend-row">
        <span
          class="sw-legend-seg"
          :style="{ backgroundColor: item.color }"
        />
        <span class="sw-legend-name">{{ item.name }}</span>
        <span class="sw-legend-speed">{{ item.speedKph }} km/h</span>
      </li>
    </ul>
  </aside>
</template>

<style scoped>
.sw-arcs-legend {
  position: absolute;
  right: 3.4rem;
  bottom: 1.1rem;
  z-index: 24;
  min-width: 175px;
  padding: 0.45rem 0.6rem;
  background: rgba(15, 23, 42, 0.78);
  backdrop-filter: blur(6px);
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 8px;
  color: #f8fafc;
  box-shadow: 0 6px 20px rgba(2, 6, 23, 0.4);
  font-size: 0.75rem;
  cursor: grab;
  user-select: none;
}
.sw-arcs-legend:active {
  cursor: grabbing;
}
.sw-legend-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.3rem;
}
.sw-legend-title {
  font-size: 0.68rem;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.sw-legend-close {
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid #334155;
  border-radius: 4px;
  background: rgba(30, 41, 59, 0.9);
  color: #e2e8f0;
  font-size: 0.68rem;
  line-height: 1;
  cursor: pointer;
}
.sw-legend-close:hover {
  border-color: #38bdf8;
  color: #38bdf8;
}
.sw-legend-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.22rem;
}
.sw-legend-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}
.sw-legend-seg {
  display: inline-block;
  width: 18px;
  height: 3px;
  border-radius: 2px;
  flex-shrink: 0;
}
.sw-legend-name {
  flex: 1;
  color: #e2e8f0;
  font-weight: 500;
}
.sw-legend-speed {
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}
</style>
