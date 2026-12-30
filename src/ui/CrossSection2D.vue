<script setup lang="ts">
import { computed, ref } from "vue";
import type { CrossSection2DResult } from "./cross-section.js";

const props = defineProps<{
  section: CrossSection2DResult;
}>();

const emit = defineEmits<{
  close: [];
  resetPick: [];
}>();

const offsetX = ref(0);
const offsetY = ref(0);
const scale = ref(1);
const rootEl = ref<HTMLElement | null>(null);

const W = 340;
const H = 160;
const PAD_L = 38;
const PAD_R = 16;
const PAD_T = 18;
const PAD_B = 26;

const conePath = computed(() => {
  const pts = props.section.points;
  if (pts.length === 0) return "";
  const maxD = Math.max(1e-3, props.section.distanceKm);
  const maxZ = Math.max(1e-3, props.section.maxDepthKm);
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  return pts
    .map((p, idx) => {
      const x = PAD_L + (p.xKm / maxD) * plotW;
      const y = PAD_T + (p.coneDepthKm / maxZ) * plotH;
      return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
});

const arcPath = computed(() => {
  const pts = props.section.points;
  if (pts.length === 0 || pts[0].arcDepthKm === undefined) return "";
  const maxD = Math.max(1e-3, props.section.distanceKm);
  const maxZ = Math.max(1e-3, props.section.maxDepthKm);
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  return pts
    .map((p, idx) => {
      const x = PAD_L + (p.xKm / maxD) * plotW;
      const y = PAD_T + ((p.arcDepthKm ?? 0) / maxZ) * plotH;
      return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
});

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
      0.7,
      Math.min(2.2, startScaleVal * (curDist / startDist)),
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
    class="sw-cross-section"
    data-testid="cross-section-panel"
    :style="{
      transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})`,
    }"
    @pointerdown="startDrag"
  >
    <div class="sw-cs-header">
      <span class="sw-cs-title">
        2D Profile: {{ section.cityAName }} ↔ {{ section.cityBName }}
      </span>
      <div class="sw-cs-actions" @pointerdown.stop>
        <button
          type="button"
          class="sw-cs-btn"
          title="Pick two new cities"
          @click="emit('resetPick')"
        >
          ↺
        </button>
        <button
          type="button"
          class="sw-cs-btn"
          title="Close 2D cross-section"
          @click="emit('close')"
        >
          ×
        </button>
      </div>
    </div>

    <svg :width="W" :height="H" class="sw-cs-svg">
      <!-- Surface baseline -->
      <line
        :x1="PAD_L"
        :y1="PAD_T"
        :x2="W - PAD_R"
        :y2="PAD_T"
        stroke="rgba(226,232,240,0.45)"
        stroke-dasharray="3 3"
      />
      <!-- Cone profile -->
      <path
        :d="conePath"
        fill="rgba(235, 222, 222, 0.22)"
        stroke="#f8fafc"
        stroke-width="2"
      />
      <!-- Terrestrial arc if connected -->
      <path
        v-if="arcPath"
        :d="arcPath"
        fill="none"
        :stroke="section.activeEdgeColor || '#38bdf8'"
        stroke-width="2.2"
      />
      <!-- Labels -->
      <text :x="PAD_L" :y="H - 8" fill="#cbd5e1" font-size="10">
        {{ section.cityAName }} ({{ section.alphaADeg.toFixed(1) }}°)
      </text>
      <text
        :x="W - PAD_R"
        :y="H - 8"
        fill="#cbd5e1"
        font-size="10"
        text-anchor="end"
      >
        {{ section.cityBName }} ({{ section.alphaBDeg.toFixed(1) }}°)
      </text>
      <text
        :x="(PAD_L + W - PAD_R) / 2"
        :y="PAD_T - 4"
        fill="#94a3b8"
        font-size="10"
        text-anchor="middle"
      >
        {{ Math.round(section.distanceKm) }} km
      </text>
      <text :x="4" :y="H - PAD_B" fill="#94a3b8" font-size="9">
        -{{ Math.round(section.maxDepthKm) }} km
      </text>
    </svg>

    <div v-if="section.activeEdgeModeName" class="sw-cs-legend">
      <span
        class="sw-cs-swatch"
        :style="{ background: section.activeEdgeColor || '#38bdf8' }"
      />
      Active link: {{ section.activeEdgeModeName }}
    </div>

    <button
      type="button"
      class="sw-cs-scale"
      title="Drag to resize"
      @pointerdown="startScale"
    >
      ⤡
    </button>
  </div>
</template>

<style scoped>
.sw-cross-section {
  position: fixed;
  bottom: 16px;
  right: 76px;
  z-index: 24;
  padding: 8px 12px 12px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.78);
  color: #f8fafc;
  border: 1px solid rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(4px);
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.28);
  cursor: move;
  user-select: none;
  touch-action: none;
  transform-origin: center center;
}

.sw-cs-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.sw-cs-title {
  font-size: 11px;
  font-weight: 600;
  color: #e2e8f0;
}

.sw-cs-actions {
  display: flex;
  gap: 4px;
}

.sw-cs-btn {
  border: none;
  background: transparent;
  color: #cbd5e1;
  font-size: 13px;
  cursor: pointer;
  padding: 0 3px;
}

.sw-cs-btn:hover {
  color: #ffffff;
}

.sw-cs-svg {
  display: block;
}

.sw-cs-legend {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
  font-size: 10px;
  color: #cbd5e1;
}

.sw-cs-swatch {
  width: 14px;
  height: 3px;
  border-radius: 2px;
}

.sw-cs-scale {
  position: absolute;
  right: 3px;
  bottom: 1px;
  border: none;
  background: transparent;
  color: #cbd5e1;
  font-size: 11px;
  cursor: nwse-resize;
  padding: 2px;
}
</style>
