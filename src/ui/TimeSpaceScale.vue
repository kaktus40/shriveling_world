<script setup lang="ts">
import { computed, ref } from "vue";
import { computeTimeScaleTicks } from "./time-scale.js";

const props = defineProps<{
  metersPerPixel: number;
  vMaxKph: number;
}>();

const emit = defineEmits<{
  close: [];
}>();

const offsetX = ref(0);
const offsetY = ref(0);
const scale = ref(1);
const spanMultiplier = ref(1);
const rotationDeg = ref(0);
const rootEl = ref<HTMLElement | null>(null);

const layout = computed(() =>
  computeTimeScaleTicks(
    props.metersPerPixel,
    props.vMaxKph,
    spanMultiplier.value,
  ),
);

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

function startRotate(ev: PointerEvent): void {
  if (ev.button !== 0 || !rootEl.value) return;
  ev.preventDefault();
  ev.stopPropagation();
  const rect = rootEl.value.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const startAngle = Math.atan2(ev.clientY - cy, ev.clientX - cx);
  const startRot = rotationDeg.value;
  const onMove = (moveEv: PointerEvent) => {
    const curAngle = Math.atan2(moveEv.clientY - cy, moveEv.clientX - cx);
    rotationDeg.value = startRot + ((curAngle - startAngle) * 180) / Math.PI;
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

function startScale(ev: PointerEvent): void {
  if (ev.button !== 0 || !rootEl.value) return;
  ev.preventDefault();
  ev.stopPropagation();
  const rect = rootEl.value.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const startDist = Math.max(12, Math.hypot(ev.clientX - cx, ev.clientY - cy));
  const startScaleVal = scale.value;
  const onMove = (moveEv: PointerEvent) => {
    const curDist = Math.max(
      12,
      Math.hypot(moveEv.clientX - cx, moveEv.clientY - cy),
    );
    scale.value = Math.max(
      0.6,
      Math.min(2.8, startScaleVal * (curDist / startDist)),
    );
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}
</script>

<template>
  <div
    ref="rootEl"
    class="sw-timescale"
    data-testid="time-space-scale"
    :style="{
      transform: `translate(${offsetX}px, ${offsetY}px) rotate(${rotationDeg}deg) scale(${scale})`,
    }"
    @pointerdown="startDrag"
  >
    <div class="sw-timescale-header">
      <span class="sw-timescale-title">Time-Space Scale (SMax)</span>
      <button
        type="button"
        class="sw-timescale-btn"
        data-testid="time-scale-shorter"
        title="Shorten scale range"
        @pointerdown.stop
        @click="spanMultiplier = Math.max(0.5, Number((spanMultiplier / 1.5).toFixed(2)))"
      >
        −
      </button>
      <button
        type="button"
        class="sw-timescale-btn"
        data-testid="time-scale-longer"
        title="Extend scale range"
        @pointerdown.stop
        @click="spanMultiplier = Math.min(4, Number((spanMultiplier * 1.5).toFixed(2)))"
      >
        +
      </button>
      <button
        type="button"
        class="sw-timescale-btn"
        title="Drag to rotate"
        @pointerdown="startRotate"
      >
        ⟳
      </button>
      <button
        type="button"
        class="sw-timescale-btn"
        title="Drag to resize"
        @pointerdown="startScale"
      >
        ⤡
      </button>
      <button
        type="button"
        class="sw-timescale-btn"
        title="Reset orientation & size"
        @pointerdown.stop
        @click="
          rotationDeg = 0;
          scale = 1;
          spanMultiplier = 1;
        "
      >
        ↺
      </button>
      <button
        type="button"
        class="sw-timescale-btn"
        title="Hide scale"
        @pointerdown.stop
        @click="emit('close')"
      >
        ✕
      </button>
    </div>

    <svg
      class="sw-timescale-svg"
      :width="layout.widthPx + 36"
      height="34"
      :viewBox="`0 0 ${layout.widthPx + 36} 34`"
    >
      <line
        x1="16"
        y1="14"
        :x2="16 + layout.widthPx"
        y2="14"
        stroke="#f8fafc"
        stroke-width="2"
      />
      <g v-for="(tick, idx) in layout.ticks" :key="idx">
        <line
          :x1="16 + tick.xPx"
          y1="8"
          :x2="16 + tick.xPx"
          y2="18"
          stroke="#38bdf8"
          stroke-width="2"
        />
        <text
          :x="16 + tick.xPx"
          y="30"
          text-anchor="middle"
          fill="#e2e8f0"
          font-size="10"
          font-weight="600"
        >
          {{ tick.label }}
        </text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.sw-timescale {
  position: absolute;
  left: 50%;
  bottom: 1.1rem;
  margin-left: -110px;
  z-index: 25;
  padding: 0.4rem 0.55rem;
  background: rgba(15, 23, 42, 0.78);
  backdrop-filter: blur(6px);
  border: 1px solid rgba(56, 189, 248, 0.45);
  border-radius: 8px;
  color: #f8fafc;
  cursor: grab;
  user-select: none;
  box-shadow: 0 6px 20px rgba(2, 6, 23, 0.45);
}
.sw-timescale:active {
  cursor: grabbing;
}
.sw-timescale-header {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  margin-bottom: 0.15rem;
}
.sw-timescale-title {
  flex: 1;
  font-size: 0.68rem;
  font-weight: 600;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.sw-timescale-btn {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1px solid #334155;
  border-radius: 4px;
  background: rgba(30, 41, 59, 0.9);
  color: #e2e8f0;
  font-size: 0.72rem;
  line-height: 1;
  cursor: pointer;
}
.sw-timescale-btn:hover {
  border-color: #38bdf8;
  color: #38bdf8;
}
.sw-timescale-svg {
  display: block;
}
</style>
