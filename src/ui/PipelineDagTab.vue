<script setup lang="ts">
import { computed, ref } from "vue";
import type { DagSnapshot, DagSnapshotNode } from "../contracts/index.js";
import { type GeneratorDocEntry, parseGeneratorDoc } from "./generator-docs.js";
import type { UiControlsState } from "./shell-state.js";

const props = defineProps<{
  snapshot: DagSnapshot | null;
  controls: UiControlsState;
}>();

const emit = defineEmits<{
  updateControls: [patch: Partial<UiControlsState>];
  close: [];
}>();

const showVariantsBar = ref(false);
const selectedResourceHover = ref<string | null>(null);
const hoveredBoxKey = ref<string | null>(null);
const zoomScale = ref(0.85);
const scrollViewportRef = ref<HTMLDivElement | null>(null);
const openVariantMenu = ref<{
  group: string;
  x: number;
  y: number;
} | null>(null);
const docModal = ref<{
  title: string;
  entries: { readonly doc: GeneratorDocEntry; readonly isActive: boolean }[];
} | null>(null);

const hoveredNonVariantDoc = computed(() => {
  const key = hoveredBoxKey.value;
  if (!key || !key.startsWith("gen:") || !layout.value) return null;
  const id = key.slice(4);
  const node = layout.value.snap.nodes.find((n) => n.id === id);
  if (!node || node.variantGroup) return null;
  const doc = parseGeneratorDoc(id, node.documentationContent);
  return doc ? { id, summary: doc.summary } : null;
});

function openDocModal(node: DagSnapshotNode): void {
  openVariantMenu.value = null;
  if (node.variantGroup && props.snapshot) {
    const vg = props.snapshot.variantGroups.find(
      (g) => g.group === node.variantGroup,
    );
    const activeId =
      props.controls.activeVariants[node.variantGroup] ??
      vg?.activeGeneratorId ??
      node.id;
    const nodeMap = new Map(props.snapshot.nodes.map((n) => [n.id, n]));
    const entries = (vg?.options ?? [{ id: node.id, label: node.id }])
      .map((opt) => {
        const doc = parseGeneratorDoc(
          opt.id,
          nodeMap.get(opt.id)?.documentationContent,
        );
        return doc ? { doc, isActive: opt.id === activeId } : null;
      })
      .filter(
        (
          x,
        ): x is {
          readonly doc: GeneratorDocEntry;
          readonly isActive: boolean;
        } => x !== null,
      );
    docModal.value = {
      title: `Variant Group: ${node.variantGroup}`,
      entries,
    };
    return;
  }
  const doc = parseGeneratorDoc(node.id, node.documentationContent);
  if (doc) {
    docModal.value = {
      title: node.id,
      entries: [{ doc, isActive: true }],
    };
  }
}

const NODE_W = 212;
const NODE_H = 52;
const SRC_H = 38;
const COL_GAP = 72;
const ROW_GAP = 12;
const PAD_X = 20;
const HEADER_H = 34;
const PAD_Y = 16;

interface PositionedBox {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const layout = computed(() => {
  const snap = props.snapshot;
  if (!snap || snap.nodes.length === 0) return null;

  let maxLevel = 0;
  const byLevel = new Map<number, DagSnapshotNode[]>();
  for (const node of snap.nodes) {
    if (node.level > maxLevel) maxLevel = node.level;
    const list = byLevel.get(node.level) ?? [];
    list.push(node);
    byLevel.set(node.level, list);
  }

  // Build upstream lookup for barycenter ordering to minimize edge crossings.
  const upstreamByNode = new Map<string, string[]>();
  for (const src of snap.externalSources) {
    for (const target of src.consumers) {
      const list = upstreamByNode.get(target) ?? [];
      list.push(`src:${src.name}`);
      upstreamByNode.set(target, list);
    }
  }
  for (const edge of snap.edges) {
    const list = upstreamByNode.get(edge.to) ?? [];
    list.push(`gen:${edge.from}`);
    upstreamByNode.set(edge.to, list);
  }

  const totalCols = maxLevel + 3;
  const colStep = NODE_W + COL_GAP;
  const colHeights: number[] = [];
  colHeights.push(
    snap.externalSources.length * SRC_H +
      Math.max(0, snap.externalSources.length - 1) * ROW_GAP,
  );
  for (let lvl = 0; lvl <= maxLevel; lvl += 1) {
    const n = (byLevel.get(lvl) ?? []).length;
    colHeights.push(n * NODE_H + Math.max(0, n - 1) * ROW_GAP);
  }
  colHeights.push(
    snap.finalSinks.length * SRC_H +
      Math.max(0, snap.finalSinks.length - 1) * ROW_GAP,
  );

  const maxColH = Math.max(240, ...colHeights);
  const contentTop = PAD_Y + HEADER_H;
  const boxes = new Map<string, PositionedBox>();
  const centerY = (k: string): number | null => {
    const b = boxes.get(k);
    return b ? b.y + b.h / 2 : null;
  };

  // Column 0: external sources (vertically centered)
  const srcStartY = contentTop + Math.max(0, (maxColH - colHeights[0]) / 2);
  snap.externalSources.forEach((src, i) => {
    boxes.set(`src:${src.name}`, {
      key: `src:${src.name}`,
      x: PAD_X,
      y: srcStartY + i * (SRC_H + ROW_GAP),
      w: NODE_W,
      h: SRC_H,
    });
  });

  // Columns 1..maxLevel+1: barycenter-sorted & vertically centered per level
  for (let lvl = 0; lvl <= maxLevel; lvl += 1) {
    const nodes = [...(byLevel.get(lvl) ?? [])].sort((a, b) => {
      const upsA = (upstreamByNode.get(a.id) ?? [])
        .map(centerY)
        .filter((y): y is number => y !== null);
      const upsB = (upstreamByNode.get(b.id) ?? [])
        .map(centerY)
        .filter((y): y is number => y !== null);
      const avgA =
        upsA.length > 0
          ? upsA.reduce((s, v) => s + v, 0) / upsA.length
          : Number.MAX_SAFE_INTEGER;
      const avgB =
        upsB.length > 0
          ? upsB.reduce((s, v) => s + v, 0) / upsB.length
          : Number.MAX_SAFE_INTEGER;
      return avgA !== avgB ? avgA - avgB : a.id.localeCompare(b.id);
    });
    const colX = PAD_X + (lvl + 1) * colStep;
    const colY =
      contentTop + Math.max(0, (maxColH - (colHeights[lvl + 1] ?? 0)) / 2);
    nodes.forEach((node, i) => {
      boxes.set(`gen:${node.id}`, {
        key: `gen:${node.id}`,
        x: colX,
        y: colY + i * (NODE_H + ROW_GAP),
        w: NODE_W,
        h: NODE_H,
      });
    });
  }

  // Last column: final sinks sorted by producer Y & vertically centered
  const sortedSinks = [...snap.finalSinks].sort((a, b) => {
    const ya = centerY(`gen:${a.producer}`) ?? 0;
    const yb = centerY(`gen:${b.producer}`) ?? 0;
    return ya !== yb ? ya - yb : a.name.localeCompare(b.name);
  });
  const sinkColX = PAD_X + (maxLevel + 2) * colStep;
  const sinkStartY =
    contentTop +
    Math.max(0, (maxColH - (colHeights[colHeights.length - 1] ?? 0)) / 2);
  sortedSinks.forEach((sink, i) => {
    boxes.set(`sink:${sink.name}`, {
      key: `sink:${sink.name}`,
      x: sinkColX,
      y: sinkStartY + i * (SRC_H + ROW_GAP),
      w: NODE_W,
      h: SRC_H,
    });
  });

  const activeByGroup = new Map<string, string>();
  for (const vg of snap.variantGroups) {
    activeByGroup.set(
      vg.group,
      props.controls.activeVariants[vg.group] ?? vg.activeGeneratorId,
    );
  }
  const activeNodeMap = new Map<string, boolean>();
  for (const node of snap.nodes) {
    activeNodeMap.set(
      node.id,
      node.variantGroup
        ? activeByGroup.get(node.variantGroup) === node.id
        : true,
    );
  }

  const arrows: {
    id: string;
    fromKey: string;
    toKey: string;
    d: string;
    resource: string;
    active: boolean;
  }[] = [];

  const mkCurve = (a: PositionedBox, b: PositionedBox) => {
    const x1 = a.x + a.w;
    const y1 = a.y + a.h / 2;
    const x2 = b.x;
    const y2 = b.y + b.h / 2;
    const dx = Math.max(28, (x2 - x1) * 0.48);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };

  for (const src of snap.externalSources) {
    const fromKey = `src:${src.name}`;
    const a = boxes.get(fromKey);
    if (!a) continue;
    for (const target of src.consumers) {
      const toKey = `gen:${target}`;
      const b = boxes.get(toKey);
      if (!b) continue;
      arrows.push({
        id: `${fromKey}->${target}`,
        fromKey,
        toKey,
        d: mkCurve(a, b),
        resource: src.name,
        active: activeNodeMap.get(target) ?? true,
      });
    }
  }
  for (const edge of snap.edges) {
    const fromKey = `gen:${edge.from}`;
    const toKey = `gen:${edge.to}`;
    const a = boxes.get(fromKey);
    const b = boxes.get(toKey);
    if (!a || !b) continue;
    arrows.push({
      id: `${fromKey}->${toKey}:${edge.resource}`,
      fromKey,
      toKey,
      d: mkCurve(a, b),
      resource: edge.resource,
      active:
        (activeNodeMap.get(edge.from) ?? true) &&
        (activeNodeMap.get(edge.to) ?? true),
    });
  }
  for (const sink of snap.finalSinks) {
    const fromKey = `gen:${sink.producer}`;
    const toKey = `sink:${sink.name}`;
    const a = boxes.get(fromKey);
    const b = boxes.get(toKey);
    if (!a || !b) continue;
    arrows.push({
      id: `${fromKey}->${toKey}`,
      fromKey,
      toKey,
      d: mkCurve(a, b),
      resource: sink.name,
      active: activeNodeMap.get(sink.producer) ?? true,
    });
  }

  const columns = [
    { label: "Inputs (CSV / GeoJSON)", x: PAD_X },
    ...Array.from({ length: maxLevel + 1 }, (_, lvl) => ({
      label: `Stage ${lvl + 1}`,
      x: PAD_X + (lvl + 1) * colStep,
    })),
    { label: "Scene Sinks", x: sinkColX },
  ];

  const width = PAD_X * 2 + totalCols * colStep - COL_GAP;
  const height = contentTop + maxColH + PAD_Y;
  return {
    snap,
    columns,
    colW: NODE_W,
    boxes,
    arrows,
    activeNodeMap,
    width,
    height,
  };
});

const connectedKeys = computed(() => {
  const focus = hoveredBoxKey.value;
  if (!focus || !layout.value) return null;
  const set = new Set<string>([focus]);
  for (const arrow of layout.value.arrows) {
    if (arrow.fromKey === focus || arrow.toKey === focus) {
      set.add(arrow.fromKey);
      set.add(arrow.toKey);
    }
  }
  return set;
});

function fitToViewport(): void {
  const el = scrollViewportRef.value;
  const l = layout.value;
  if (!el || !l) return;
  const scaleX = (el.clientWidth - 16) / l.width;
  const scaleY = (el.clientHeight - 16) / l.height;
  zoomScale.value = Math.max(0.3, Math.min(1.2, Math.min(scaleX, scaleY)));
}

function openVariantPicker(node: DagSnapshotNode): void {
  if (!node.variantGroup) return;
  const box = layout.value?.boxes.get(`gen:${node.id}`);
  if (
    openVariantMenu.value &&
    openVariantMenu.value.group === node.variantGroup
  ) {
    openVariantMenu.value = null;
    return;
  }
  openVariantMenu.value = {
    group: node.variantGroup,
    x: box ? box.x : 24,
    y: box ? box.y + box.h + 6 : 24,
  };
}

const openVariantGroupDef = computed(() => {
  if (!openVariantMenu.value || !props.snapshot) return null;
  return (
    props.snapshot.variantGroups.find(
      (vg) => vg.group === openVariantMenu.value?.group,
    ) ?? null
  );
});

function selectVariant(group: string | undefined, generatorId: string): void {
  if (!group) return;
  openVariantMenu.value = null;
  emit("updateControls", {
    activeVariants: {
      ...props.controls.activeVariants,
      [group]: generatorId,
    },
  });
}
</script>

<template>
  <div
    class="sw-dag-root is-fullscreen"
    data-testid="pipeline-dag-panel"
    @click="openVariantMenu = null"
    @keydown.escape="
      openVariantMenu = null;
      docModal = null;
    "
  >
    <div class="sw-dag-header">
      <div>
        <h2>Pipeline &amp; DAG</h2>
        <p class="sw-hint">
          Hover a non-variant generator for a summary · Left-click any generator for full scientific docs &amp; diagrams (or all variants in a group) · Right-click a yellow variant box to switch.
        </p>
      </div>
      <div class="sw-dag-actions">
        <div v-if="layout" class="sw-dag-zoom">
          <button
            type="button"
            class="sw-dag-tool-btn"
            title="Zoom out"
            @click="zoomScale = Math.max(0.3, +(zoomScale - 0.1).toFixed(2))"
          >
            −
          </button>
          <span class="sw-dag-zoom-pct">{{ Math.round(zoomScale * 100) }}%</span>
          <button
            type="button"
            class="sw-dag-tool-btn"
            title="Zoom in"
            @click="zoomScale = Math.min(1.5, +(zoomScale + 0.1).toFixed(2))"
          >
            +
          </button>
          <button
            type="button"
            class="sw-dag-tool-btn"
            title="Fit DAG to view"
            @click="fitToViewport"
          >
            Fit
          </button>
        </div>
        <button
          v-if="snapshot && snapshot.variantGroups.length > 0"
          type="button"
          class="sw-dag-tool-btn"
          @click="showVariantsBar = !showVariantsBar"
        >
          {{ showVariantsBar ? "Hide Variants" : "Variants" }}
        </button>
        <button
          type="button"
          class="sw-dag-expand-btn"
          data-testid="dag-close-btn"
          @click="emit('close')"
        >
          Close ✕
        </button>
      </div>
    </div>

    <div
      v-if="snapshot && snapshot.variantGroups.length > 0"
      v-show="showVariantsBar"
      class="sw-dag-variants-bar"
      data-testid="variant-groups-panel"
    >
      <div
        v-for="vg in snapshot.variantGroups"
        :key="vg.group"
        class="sw-dag-variant-pill"
        :data-testid="`variant-group-${vg.group}`"
      >
        <strong>{{ vg.group }}</strong>
        <label
          v-for="opt in vg.options"
          :key="opt.id"
          class="sw-dag-variant-opt"
        >
          <input
            type="radio"
            :name="`dag-variant-${vg.group}`"
            :value="opt.id"
            :data-testid="`variant-radio-${opt.id}`"
            :checked="
              (controls.activeVariants[vg.group] ?? vg.activeGeneratorId) ===
              opt.id
            "
            @change="selectVariant(vg.group, opt.id)"
          />
          <span>{{ opt.label }}</span>
        </label>
      </div>
    </div>

    <div class="sw-dag-legend">
      <span class="sw-dag-badge is-src">Inputs</span>
      <span class="sw-dag-badge is-cpu">CPU</span>
      <span class="sw-dag-badge is-gpu">GPU</span>
      <span class="sw-dag-badge is-hybrid">Hybrid</span>
      <span class="sw-dag-badge is-variant">Variant (Left-click: docs · Right-click: switch)</span>
      <span class="sw-dag-badge is-sink">Sinks</span>
      <span v-if="selectedResourceHover" class="sw-dag-hover-res">
        Data: <strong>{{ selectedResourceHover }}</strong>
      </span>
    </div>

    <div
      v-if="hoveredNonVariantDoc"
      class="sw-dag-hover-summary"
      data-testid="dag-hover-summary"
    >
      <strong>{{ hoveredNonVariantDoc.id }}:</strong>
      <span>{{ hoveredNonVariantDoc.summary }}</span>
    </div>

    <div
      v-if="layout"
      ref="scrollViewportRef"
      class="sw-dag-canvas-scroll"
      data-testid="dag-canvas"
    >
      <div
        class="sw-dag-zoom-wrap"
        :style="{
          width: `${Math.ceil(layout.width * zoomScale)}px`,
          height: `${Math.ceil(layout.height * zoomScale)}px`,
        }"
      >
        <div
          class="sw-dag-stage"
          :style="{
            width: `${layout.width}px`,
            height: `${layout.height}px`,
            transform: `scale(${zoomScale})`,
            transformOrigin: 'top left',
          }"
        >
          <!-- Column bands & stage headers -->
          <div
            v-for="(col, ci) in layout.columns"
            :key="`col:${ci}`"
            class="sw-dag-col-band"
            :class="{ 'is-alt': ci % 2 === 1 }"
            :style="{
              left: `${col.x - 10}px`,
              width: `${layout.colW + 20}px`,
              height: `${layout.height}px`,
            }"
          >
            <div class="sw-dag-col-header">{{ col.label }}</div>
          </div>

          <svg
            class="sw-dag-svg"
            :width="layout.width"
            :height="layout.height"
            aria-hidden="true"
          >
            <defs>
              <marker
                id="dag-arrow"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <polygon points="0 0, 8 3, 0 6" fill="#64748b" />
              </marker>
              <marker
                id="dag-arrow-active"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <polygon points="0 0, 8 3, 0 6" fill="#38bdf8" />
              </marker>
              <marker
                id="dag-arrow-focus"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <polygon points="0 0, 8 3, 0 6" fill="#facc15" />
              </marker>
            </defs>
            <path
              v-for="arrow in layout.arrows"
              :key="arrow.id"
              :d="arrow.d"
              fill="none"
              :stroke="
                selectedResourceHover === arrow.resource ||
                (hoveredBoxKey &&
                  (arrow.fromKey === hoveredBoxKey ||
                    arrow.toKey === hoveredBoxKey))
                  ? '#facc15'
                  : arrow.active
                    ? '#38bdf8'
                    : '#334155'
              "
              :stroke-width="
                selectedResourceHover === arrow.resource ||
                (hoveredBoxKey &&
                  (arrow.fromKey === hoveredBoxKey ||
                    arrow.toKey === hoveredBoxKey))
                  ? 2.2
                  : 1.25
              "
              :stroke-opacity="
                hoveredBoxKey
                  ? arrow.fromKey === hoveredBoxKey ||
                    arrow.toKey === hoveredBoxKey
                    ? 0.95
                    : 0.1
                  : arrow.active
                    ? 0.55
                    : 0.2
              "
              :marker-end="
                hoveredBoxKey &&
                (arrow.fromKey === hoveredBoxKey ||
                  arrow.toKey === hoveredBoxKey)
                  ? 'url(#dag-arrow-focus)'
                  : arrow.active
                    ? 'url(#dag-arrow-active)'
                    : 'url(#dag-arrow)'
              "
              @mouseenter="selectedResourceHover = arrow.resource"
              @mouseleave="selectedResourceHover = null"
            >
              <title>{{ arrow.resource }}</title>
            </path>
          </svg>

          <!-- Column 0: External Sources -->
          <div
            v-for="src in layout.snap.externalSources"
            :key="`src:${src.name}`"
            class="sw-dag-box is-src"
            :class="{
              'is-dimmed':
                connectedKeys !== null &&
                !connectedKeys.has(`src:${src.name}`),
            }"
            :style="{
              left: `${layout.boxes.get(`src:${src.name}`)?.x ?? 0}px`,
              top: `${layout.boxes.get(`src:${src.name}`)?.y ?? 0}px`,
              width: `${layout.boxes.get(`src:${src.name}`)?.w ?? 212}px`,
              height: `${layout.boxes.get(`src:${src.name}`)?.h ?? 38}px`,
            }"
            :title="`Input: ${src.name} → ${src.consumers.join(', ')}`"
            @mouseenter="
              hoveredBoxKey = `src:${src.name}`;
              selectedResourceHover = src.name;
            "
            @mouseleave="
              hoveredBoxKey = null;
              selectedResourceHover = null;
            "
          >
            <span class="sw-dag-box-title">{{ src.name }}</span>
            <span class="sw-dag-box-sub">input source</span>
          </div>

          <!-- Generator Rectangles -->
          <button
            v-for="node in layout.snap.nodes"
            :key="`gen:${node.id}`"
            type="button"
            class="sw-dag-box"
            :class="[
              `is-${node.kind}`,
              {
                'is-variant': Boolean(node.variantGroup),
                'is-paused': !(layout.activeNodeMap.get(node.id) ?? true),
                'is-active-variant':
                  Boolean(node.variantGroup) &&
                  (layout.activeNodeMap.get(node.id) ?? false),
                'is-dimmed':
                  connectedKeys !== null &&
                  !connectedKeys.has(`gen:${node.id}`),
              },
            ]"
            :data-testid="`dag-node-${node.id}`"
            :style="{
              left: `${layout.boxes.get(`gen:${node.id}`)?.x ?? 0}px`,
              top: `${layout.boxes.get(`gen:${node.id}`)?.y ?? 0}px`,
              width: `${layout.boxes.get(`gen:${node.id}`)?.w ?? 212}px`,
              height: `${layout.boxes.get(`gen:${node.id}`)?.h ?? 52}px`,
            }"
            :title="`${node.id} (${node.kind}) — out: ${node.outputs.join(', ')}`"
            @mouseenter="hoveredBoxKey = `gen:${node.id}`"
            @mouseleave="hoveredBoxKey = null"
            @click.stop="openDocModal(node)"
            @contextmenu.prevent.stop="openVariantPicker(node)"
          >
            <span class="sw-dag-box-title">{{ node.id }}</span>
            <span class="sw-dag-box-sub">
              {{ node.kind }}
              <template v-if="node.gpuIslandId"> · GPU#{{ node.gpuIslandId }}</template>
              <template v-if="node.variantGroup">
                · {{ layout.activeNodeMap.get(node.id) ? "ACTIVE" : "PAUSED" }} ▾
              </template>
            </span>
          </button>

          <!-- Anchored variant selection dropdown menu -->
          <div
            v-if="openVariantMenu && openVariantGroupDef"
            class="sw-dag-variant-menu"
            data-testid="dag-variant-menu"
            :style="{
              left: `${openVariantMenu.x}px`,
              top: `${openVariantMenu.y}px`,
            }"
            @click.stop
          >
            <div class="sw-dag-variant-menu-title">
              {{ openVariantGroupDef.group }}
            </div>
            <button
              v-for="opt in openVariantGroupDef.options"
              :key="opt.id"
              type="button"
              class="sw-dag-variant-menu-item"
              :class="{
                'is-selected':
                  (controls.activeVariants[openVariantGroupDef.group] ??
                    openVariantGroupDef.activeGeneratorId) === opt.id,
              }"
              :data-testid="`dag-variant-option-${opt.id}`"
              @click="selectVariant(openVariantGroupDef.group, opt.id)"
            >
              <span>{{ opt.label }}</span>
              <span class="sw-dag-variant-menu-id">{{ opt.id }}</span>
            </button>
          </div>

          <!-- Final Column: Scene Sinks -->
          <div
            v-for="sink in layout.snap.finalSinks"
            :key="`sink:${sink.name}`"
            class="sw-dag-box is-sink"
            :class="{
              'is-dimmed':
                connectedKeys !== null &&
                !connectedKeys.has(`sink:${sink.name}`),
            }"
            :style="{
              left: `${layout.boxes.get(`sink:${sink.name}`)?.x ?? 0}px`,
              top: `${layout.boxes.get(`sink:${sink.name}`)?.y ?? 0}px`,
              width: `${layout.boxes.get(`sink:${sink.name}`)?.w ?? 212}px`,
              height: `${layout.boxes.get(`sink:${sink.name}`)?.h ?? 38}px`,
            }"
            :title="`${sink.name} ← ${sink.producer} (${sink.targetScene})`"
            @mouseenter="
              hoveredBoxKey = `sink:${sink.name}`;
              selectedResourceHover = sink.name;
            "
            @mouseleave="
              hoveredBoxKey = null;
              selectedResourceHover = null;
            "
          >
            <span class="sw-dag-box-title">{{ sink.name }}</span>
            <span class="sw-dag-box-sub">{{ sink.targetScene }}</span>
          </div>
        </div>
      </div>
    </div>
    <p v-else class="sw-hint">
      Load a dataset to inspect the active generator DAG.
    </p>

    <div
      v-if="docModal"
      class="sw-dag-modal-backdrop"
      data-testid="dag-doc-modal"
      @click.self="docModal = null"
    >
      <div class="sw-dag-modal-card" @click.stop>
        <div class="sw-dag-modal-head">
          <h3>{{ docModal.title }}</h3>
          <button
            type="button"
            class="sw-dag-tool-btn"
            data-testid="dag-doc-modal-close"
            @click="docModal = null"
          >
            Close ✕
          </button>
        </div>
        <div class="sw-dag-modal-body">
          <article
            v-for="item in docModal.entries"
            :key="item.doc.id"
            class="sw-dag-doc-article"
            :class="{ 'is-active-doc': item.isActive }"
          >
            <div v-if="docModal.entries.length > 1" class="sw-dag-doc-status">
              <span class="sw-dag-doc-badge">
                {{ item.isActive ? "ACTIVE VARIANT" : "PAUSED VARIANT" }}
              </span>
            </div>
            <!-- eslint-disable-next-line vue/no-v-html -->
            <div class="sw-dag-doc-html" v-html="item.doc.html" />
          </article>
        </div>
      </div>
    </div>
  </div>
</template>
