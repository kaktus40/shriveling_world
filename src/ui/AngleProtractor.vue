<script setup lang="ts">
import { computed, ref } from "vue";
import type { YearAngleMetrics } from "./viewport-runtime.js";

const props = defineProps<{
  metrics: YearAngleMetrics;
}>();

const emit = defineEmits<{
  close: [];
}>();

const offsetX = ref(0);
const offsetY = ref(0);
const scale = ref(1);
const rotationDeg = ref(0);
const customAlphaDeg = ref<number | null>(null);
const rootEl = ref<HTMLElement | null>(null);

const datasetAlphaDeg = computed(
  () => (props.metrics.roadAlphaRadians * 180) / Math.PI,
);
const activeAlphaDeg = computed(
  () => customAlphaDeg.value ?? datasetAlphaDeg.value,
);
const activeAlphaRad = computed(() => (activeAlphaDeg.value * Math.PI) / 180);
const openingDeg = computed(() => Math.max(0, 2 * (90 - activeAlphaDeg.value)));
const speedRatio = computed(() => {
  const cosA = Math.cos(activeAlphaRad.value);
  return cosA > 1e-6 ? 1 / cosA : 1;
});

const geometry = computed(() => {
  const tanA = Math.max(0.05, Math.tan(activeAlphaRad.value));
  const baseWidth = 90;
  const rawHeight = tanA * (baseWidth / 2);
  const maxHeight = 200;
  const factor = rawHeight > maxHeight ? maxHeight / rawHeight : 1;
  const width = Math.max(14, baseWidth * factor);
  const height = Math.max(14, rawHeight * factor);
  return { width, height };
});

const tooltipText = computed(() => {
  const lines = [
    `Slope (α): ${activeAlphaDeg.value.toFixed(1)}°${customAlphaDeg.value !== null ? ` (dataset: ${datasetAlphaDeg.value.toFixed(1)}°)` : ""}`,
    `Opening 2(90°−α): ${openingDeg.value.toFixed(1)}°`,
    `Speed ratio: ${speedRatio.value.toFixed(2)} × road speed`,
    `Rotation: ${Math.round(rotationDeg.value)}°`,
    ...props.metrics.modeSpeeds
      .filter((m) => m.active && m.speedKph !== null && m.alphaDeg !== null)
      .map(
        (m) =>
          `${m.name}: ${Math.round(m.speedKph as number)} km/h (α=${(m.alphaDeg as number).toFixed(1)}°)`,
      ),
  ];
  return lines.join("\n");
});

function startDrag(ev: PointerEvent): void {
  const target = ev.target as HTMLElement;
  if (target.closest("button, input, .sw-protractor-handle")) return;
  ev.preventDefault();
  const startX = ev.clientX;
  const startY = ev.clientY;
  const initX = offsetX.value;
  const initY = offsetY.value;

  const onMove = (e: PointerEvent) => {
    offsetX.value = initX + (e.clientX - startX);
    offsetY.value = initY + (e.clientY - startY);
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

function startRotate(ev: PointerEvent): void {
  ev.preventDefault();
  ev.stopPropagation();
  const el = rootEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const startAngle = Math.atan2(ev.clientY - cy, ev.clientX - cx);
  const initDeg = rotationDeg.value;

  const onMove = (e: PointerEvent) => {
    const curAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
    let deltaDeg = ((curAngle - startAngle) * 180) / Math.PI;
    if (deltaDeg > 180) deltaDeg -= 360;
    if (deltaDeg < -180) deltaDeg += 360;
    rotationDeg.value = Math.round((initDeg + deltaDeg) * 10) / 10;
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

function startScale(ev: PointerEvent): void {
  ev.preventDefault();
  ev.stopPropagation();
  const startX = ev.clientX;
  const startY = ev.clientY;
  const initScale = scale.value;

  const onMove = (e: PointerEvent) => {
    const delta = (e.clientX - startX + (e.clientY - startY)) / 120;
    scale.value = Math.max(0.4, Math.min(4, initScale + delta));
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

function resetAll(): void {
  offsetX.value = 0;
  offsetY.value = 0;
  scale.value = 1;
  rotationDeg.value = 0;
  customAlphaDeg.value = null;
}
</script>

<template>
  <div
    ref="rootEl"
    class="sw-protractor"
    data-testid="angle-protractor"
    :title="tooltipText"
    :style="{
      transform: `translate(${offsetX}px, ${offsetY}px) rotate(${rotationDeg}deg) scale(${scale})`,
    }"
    @pointerdown="startDrag"
  >
    <div
      class="sw-protractor-rotate-handle sw-protractor-handle"
      data-testid="protractor-rotate-handle"
      title="Drag to rotate"
      @pointerdown="startRotate"
    >
      ⟳
    </div>

    <div class="sw-protractor-actions">
      <button
        type="button"
        class="sw-protractor-btn"
        title="Reset angle, rotation & position"
        @click="resetAll"
      >
        ↺
      </button>
      <button
        type="button"
        class="sw-protractor-btn"
        title="Hide angle tool"
        @click="emit('close')"
      >
        ×
      </button>
    </div>

    <svg
      class="sw-protractor-svg"
      :width="geometry.width"
      :height="geometry.height"
      :viewBox="`0 0 ${geometry.width} ${geometry.height}`"
    >
      <polygon
        :points="`1,1 ${geometry.width - 1},1 ${geometry.width / 2},${geometry.height - 1}`"
        fill="rgba(37, 99, 235, 0.1)"
        stroke="#0000ff"
        stroke-width="2"
      />
    </svg>

    <div class="sw-protractor-readout">
      α {{ activeAlphaDeg.toFixed(1) }}° · {{ openingDeg.toFixed(1) }}°
      ({{ speedRatio.toFixed(1) }}×)
    </div>

    <div class="sw-protractor-controls" @pointerdown.stop>
      <label class="sw-protractor-slider-row">
        <span>α</span>
        <input
          type="range"
          data-testid="protractor-alpha-slider"
          min="5"
          max="89.5"
          step="0.5"
          :value="activeAlphaDeg"
          @input="
            customAlphaDeg = Number(($event.target as HTMLInputElement).value)
          "
        />
      </label>
    </div>

    <div
      class="sw-protractor-scale sw-protractor-handle"
      data-testid="protractor-scale-handle"
      title="Drag to resize proportionally"
      @pointerdown="startScale"
    >
      ⤡
    </div>
  </div>
</template>

<style scoped>
.sw-protractor {
  position: absolute;
  right: 156px;
  bottom: 1rem;
  z-index: 25;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.2rem;
  padding: 0.35rem 0.5rem 0.45rem;
  background: rgba(255, 255, 255, 0.85);
  border: 1px dashed #2563eb;
  border-radius: 6px;
  cursor: move;
  user-select: none;
  transform-origin: center center;
}
.sw-protractor-rotate-handle {
  position: absolute;
  top: -26px;
  left: 50%;
  transform: translateX(-50%);
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.8rem;
  background: #eff6ff;
  color: #1d4ed8;
  border: 1px solid #2563eb;
  border-radius: 50%;
  cursor: grab;
}
.sw-protractor-rotate-handle:active {
  cursor: grabbing;
}
.sw-protractor-actions {
  display: flex;
  gap: 0.25rem;
  align-self: flex-end;
}
.sw-protractor-btn {
  width: 20px;
  height: 20px;
  padding: 0;
  font-size: 0.72rem;
  line-height: 1;
  border: 1px solid #94a3b8;
  border-radius: 4px;
  background: #f8fafc;
  color: #0f172a;
  cursor: pointer;
}
.sw-protractor-svg {
  display: block;
}
.sw-protractor-readout {
  font-size: 0.7rem;
  font-weight: 700;
  color: #1e3a8a;
  white-space: nowrap;
}
.sw-protractor-controls {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  width: 112px;
  cursor: default;
}
.sw-protractor-slider-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.68rem;
  font-weight: 600;
  color: #1e3a8a;
}
.sw-protractor-slider-row input {
  width: 100%;
  margin: 0;
  accent-color: #2563eb;
}
.sw-protractor-scale {
  position: absolute;
  right: -8px;
  bottom: -8px;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.7rem;
  line-height: 1;
  border: 1px solid #2563eb;
  border-radius: 50%;
  background: #eff6ff;
  color: #1d4ed8;
  cursor: nwse-resize;
}
</style>
