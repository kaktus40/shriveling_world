<script setup lang="ts">
import { ref } from "vue";

defineProps<{
  year: number;
}>();

const emit = defineEmits<{
  close: [];
}>();

const offsetX = ref(0);
const offsetY = ref(0);
const scale = ref(1);
const rootEl = ref<HTMLElement | null>(null);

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
      0.6,
      Math.min(3.0, startScaleVal * (curDist / startDist)),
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
    class="sw-year-badge"
    data-testid="year-badge"
    :style="{
      transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})`,
    }"
    @pointerdown="startDrag"
  >
    <div class="sw-year-badge-header">
      <span class="sw-year-badge-title">Year</span>
      <button
        type="button"
        class="sw-year-badge-close"
        title="Hide year overlay"
        @pointerdown.stop
        @click="emit('close')"
      >
        ×
      </button>
    </div>
    <div class="sw-year-badge-value" data-testid="year-badge-value">
      {{ year }}
    </div>
    <button
      type="button"
      class="sw-year-badge-scale"
      title="Drag to resize"
      @pointerdown="startScale"
    >
      ⤡
    </button>
  </div>
</template>

<style scoped>
.sw-year-badge {
  position: fixed;
  top: 56px;
  right: 156px;
  z-index: 23;
  min-width: 96px;
  padding: 6px 12px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.72);
  color: #f8fafc;
  border: 1px solid rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(4px);
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.24);
  cursor: move;
  user-select: none;
  touch-action: none;
  text-align: center;
  transform-origin: center center;
}

.sw-year-badge-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 2px;
}

.sw-year-badge-title {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #cbd5e1;
}

.sw-year-badge-close {
  border: none;
  background: transparent;
  color: #cbd5e1;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}

.sw-year-badge-close:hover {
  color: #ffffff;
}

.sw-year-badge-value {
  font-size: 28px;
  font-weight: 700;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.sw-year-badge-scale {
  position: absolute;
  right: 3px;
  bottom: 1px;
  border: none;
  background: transparent;
  color: #cbd5e1;
  font-size: 11px;
  line-height: 1;
  cursor: nwse-resize;
  padding: 2px;
}

.sw-year-badge-scale:hover {
  color: #ffffff;
}
</style>
