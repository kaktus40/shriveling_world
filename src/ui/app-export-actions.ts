/**
 * @module src/ui/app-export-actions
 * Export and preset import/download helpers for `src/App.vue`.
 */

import type { Ref } from "vue";
import {
  parseArticlePreset,
  serializeArticlePreset,
} from "./article-preset.js";
import { composeHighResPng } from "./png-exporter.js";
import {
  formatValidationReportTxt,
  type GroupedCsvDiagnostics,
  type UiControlsState,
} from "./shell-state.js";
import type { ViewportRuntime, YearAngleMetrics } from "./viewport-runtime.js";
import { createWebmTimelineRecorder } from "./webm-exporter.js";

export interface LoadedSummaryMeta {
  datasetId: string;
  cityCount: number;
  edgeCount: number;
  firstYear: number;
  lastYear: number;
  coneLengthRatio?: number;
  coneLengthMeters?: number;
}

export interface ExportActionsContext {
  viewportRef: Ref<HTMLCanvasElement | null>;
  getViewportRuntime: () => ViewportRuntime | null;
  loadedSummary: Ref<LoadedSummaryMeta | null>;
  selectedDatasetId: () => string;
  controls: () => UiControlsState;
  diagnostics: () => readonly GroupedCsvDiagnostics[];
  availableDatasets: Ref<string[]>;
  angleMetrics: Ref<YearAngleMetrics | null>;
  metersPerPixel: Ref<number>;
  yearPlaySpeed: Ref<number>;
  isRecordingWebm: Ref<boolean>;
  pngScaleFactor: Ref<1 | 2 | 4>;
  pngIncludeOverlays: Ref<boolean>;
  pngIncludeAttribution: Ref<boolean>;
  exportWithCountries: Ref<boolean>;
  showAngleProtractor: Ref<boolean>;
  showTimeScale: Ref<boolean>;
  showArcsLegend: Ref<boolean>;
  showYearBadge: Ref<boolean>;
  presetStatus: Ref<string>;
  updateControls: (patch: Partial<UiControlsState>) => void;
  setDatasetId: (id: string) => void;
  reloadDataset: () => Promise<void>;
}

/**
 * Triggers a browser file download for a binary payload.
 */
export function downloadBinary(
  bytes: Uint8Array,
  filename: string,
  mime: string,
): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Creates the export/preset action handlers bound to `App.vue` state.
 */
export function createAppExportActions(ctx: ExportActionsContext) {
  async function onExportWebm(): Promise<void> {
    if (
      !ctx.viewportRef.value ||
      !ctx.loadedSummary.value ||
      ctx.isRecordingWebm.value
    ) {
      return;
    }
    ctx.isRecordingWebm.value = true;
    try {
      const startYear = ctx.loadedSummary.value.firstYear;
      const endYear = ctx.loadedSummary.value.lastYear;
      const blob = await new Promise<Blob>((resolve, reject) => {
        void createWebmTimelineRecorder({
          canvas: ctx.viewportRef.value as HTMLCanvasElement,
          startYear,
          endYear,
          fps: 24,
          yearsPerSecond: Math.max(1, ctx.yearPlaySpeed.value * 2),
          onStepYear: (yr) => {
            ctx.updateControls({ year: yr });
          },
          onFinished: resolve,
        }).catch(reject);
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `shriveling-${ctx.loadedSummary.value.datasetId}-${startYear}-${endYear}.webm`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      ctx.isRecordingWebm.value = false;
    }
  }

  async function onExportPng(): Promise<void> {
    const runtime = ctx.getViewportRuntime();
    if (!runtime || !ctx.loadedSummary.value) return;
    const frame = runtime.captureCanvasPng(ctx.pngScaleFactor.value);
    if (!frame) return;
    const ctrl = ctx.controls();
    const blob = await composeHighResPng({
      baseImageDataUrl: frame.dataUrl,
      width: frame.width,
      height: frame.height,
      scaleFactor: ctx.pngScaleFactor.value,
      includeOverlays: ctx.pngIncludeOverlays.value,
      includeAttribution: ctx.pngIncludeAttribution.value,
      year: Math.round(ctrl.year),
      angleMetrics: ctx.angleMetrics.value,
      metersPerPixel: ctx.metersPerPixel.value,
      modeColors: ctrl.modeColors,
      modeCurveShapes: ctrl.modeCurveShapes,
      defaultCurveShape: ctrl.curveShape,
      showYearBadge: ctx.showYearBadge.value,
      showTimeScale: ctx.showTimeScale.value,
      showArcsLegend: ctx.showArcsLegend.value,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shriveling-${ctx.loadedSummary.value.datasetId}-${Math.round(ctrl.year)}-${ctx.pngScaleFactor.value}x.png`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function onExportPreset(): void {
    if (!ctx.loadedSummary.value) return;
    const ctrl = ctx.controls();
    const json = serializeArticlePreset({
      datasetId: ctx.loadedSummary.value.datasetId,
      controls: ctrl,
      camera: ctx.getViewportRuntime()?.getCameraSnapshot() ?? null,
      hud: {
        showAngleProtractor: ctx.showAngleProtractor.value,
        showTimeScale: ctx.showTimeScale.value,
        showArcsLegend: ctx.showArcsLegend.value,
        showYearBadge: ctx.showYearBadge.value,
      },
    });
    const bytes = new TextEncoder().encode(json);
    downloadBinary(
      bytes,
      `preset-${ctx.loadedSummary.value.datasetId}-${ctrl.year}.json`,
      "application/json;charset=utf-8",
    );
    ctx.presetStatus.value = "Preset saved.";
  }

  async function onImportPreset(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const preset = parseArticlePreset(text);
      if (
        preset.datasetId &&
        preset.datasetId !== ctx.selectedDatasetId() &&
        ctx.availableDatasets.value.includes(preset.datasetId)
      ) {
        ctx.setDatasetId(preset.datasetId);
        await ctx.reloadDataset();
      }
      ctx.updateControls(preset.controls);
      if (preset.hud) {
        ctx.showAngleProtractor.value = preset.hud.showAngleProtractor;
        ctx.showTimeScale.value = preset.hud.showTimeScale;
        ctx.showArcsLegend.value = preset.hud.showArcsLegend;
        ctx.showYearBadge.value = preset.hud.showYearBadge;
      }
      if (preset.camera) {
        ctx.getViewportRuntime()?.applyCameraSnapshot(preset.camera);
      }
      ctx.presetStatus.value = `Preset loaded (${preset.datasetId}, ${preset.controls.year ?? ctx.controls().year}).`;
    } catch (err) {
      ctx.presetStatus.value = `Preset error: ${String(err)}`;
    }
  }

  function onExportObj(): void {
    const zip = ctx.getViewportRuntime()?.exportModelObj({
      includeCountries: ctx.exportWithCountries.value,
    });
    if (zip) downloadBinary(zip, "scene.zip", "application/zip");
  }

  function onExportGlb(): void {
    const glb = ctx.getViewportRuntime()?.exportModelGlb({
      includeCountries: ctx.exportWithCountries.value,
    });
    if (glb) downloadBinary(glb, "scene.glb", "model/gltf-binary");
  }

  function onExportDiagnosticsReport(): void {
    const diags = ctx.diagnostics();
    if (diags.length === 0 && !ctx.loadedSummary.value) return;
    const datasetId =
      ctx.loadedSummary.value?.datasetId ??
      ctx.selectedDatasetId() ??
      "dataset";
    const report =
      diags.length > 0
        ? formatValidationReportTxt(datasetId, diags)
        : `${formatValidationReportTxt(datasetId, [])}No validation issues detected.\n`;
    const bytes = new TextEncoder().encode(report);
    const safeId = datasetId.replace(/[^a-zA-Z0-9._-]+/g, "_");
    downloadBinary(
      bytes,
      `${safeId}-validation-report.txt`,
      "text/plain;charset=utf-8",
    );
  }

  return {
    onExportWebm,
    onExportPng,
    onExportPreset,
    onImportPreset,
    onExportObj,
    onExportGlb,
    onExportDiagnosticsReport,
  };
}
