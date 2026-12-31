/**
 * @module src/ui/viewport-runtime
 * Interactive 3D viewport runtime (`Three.js` or `Babylon.js`) with incremental
 * stage caching, `requestAnimationFrame` coalescing, and in-place vertex updates
 * for fluid year & projection-blend sliders (`L20-SCENE-ADAPTERS`, `L21-UI-SHELL`).
 */

import {
  type ComputeProfile,
  type DagSnapshot,
  EARTH_RADIUS_METERS,
  type SceneRendererKind,
  type VariantGroupState,
} from "../contracts/index.js";
import type { PreparedDataset } from "../core/data/preparation.js";
import {
  buildPreparedGpuSceneCache,
  type PreparedGpuSceneCache as CorePreparedGpuSceneCache,
  syncExcludedSpeedTable,
} from "../core/orchestrator/dataset-pipeline.js";
import {
  createOnDemandViewportPipeline,
  type ExtrudedCountryMeshMeta,
} from "../core/orchestrator/on-demand-pipeline.js";
import type { CameraSnapshot } from "./article-preset.js";
import type { CrossSection2DResult } from "./cross-section.js";
import { exportSceneToGlb } from "./glb-exporter.js";
import { exportSceneToZip } from "./obj-exporter.js";
import type {
  ConeShapeMode,
  ModeCurveShape,
  UiControlsState,
} from "./shell-state.js";
import { createViewportBackendHost } from "./viewport-backend-host.js";
import {
  appendEndpointSpheres,
  buildExtrudedCountryMesh,
  createPackerScratch,
  filterAerialCurves,
  maskKnnForKMax,
  packConeColors,
  packStitchedConeColors,
  packTerrestrialArcColors,
  packTubeFromCenterlines,
  packUnprojectedCones,
  packUnprojectedConeUvs,
  packUnprojectedCountries,
  packUnprojectedCurves,
  resolveModeCurveShape,
} from "./viewport-geometry-packers.js";
import {
  computeViewportCrossSection,
  computeYearAngleMetrics,
  drawLabelsOverlayToCanvas,
  type YearAngleMetrics,
} from "./viewport-queries.js";

export type { YearAngleMetrics } from "./viewport-queries.js";

type PreparedGpuSceneCache = CorePreparedGpuSceneCache<ExtrudedCountryMeshMeta>;

/** Dataset-derived metrics returned to the UI shell after scene setup. */
export interface ViewportDatasetMetrics {
  readonly coneLengthMeters: number;
  readonly coneLengthRatio: number;
}

/** Public handle for the interactive 3D viewport runtime. */
export interface ViewportRuntime {
  setRenderer(kind: SceneRendererKind): void;
  setProfile(profile: ComputeProfile): void;
  setDataset(
    prepared: PreparedDataset,
    geojson: unknown | null,
  ): Promise<ViewportDatasetMetrics>;
  renderControls(controls: UiControlsState): void;
  setSelectedCity(cityCode: number | null): void;
  focusCity(cityCode: number): void;
  exportModelObj(options?: { includeCountries?: boolean }): Uint8Array | null;
  exportModelGlb(options?: { includeCountries?: boolean }): Uint8Array | null;
  getMetersPerPixel(): number;
  getYearAngleMetrics(
    year: number,
    modeCurveShapes?: Readonly<Record<number, ModeCurveShape>>,
  ): YearAngleMetrics | null;
  captureCanvasPng(scaleFactor: 1 | 2 | 4): {
    dataUrl: string;
    width: number;
    height: number;
  } | null;
  getCameraSnapshot(): CameraSnapshot | null;
  applyCameraSnapshot(snap: CameraSnapshot): void;
  pickCityAtScreen(
    clientX: number,
    clientY: number,
    maxRadiusPx?: number,
  ): { cityIndex: number; cityCode: number; cityName: string } | null;
  setCrossSectionCities(
    cityAIndex: number | null,
    cityBIndex: number | null,
  ): void;
  getCrossSectionData(
    cityAIndex: number,
    cityBIndex: number,
    year: number,
    coneShapeMode: ConeShapeMode,
    modeCurveShapes?: Readonly<Record<number, ModeCurveShape>>,
    modeColors?: Readonly<Record<number, string>>,
  ): CrossSection2DResult | null;
  getVariantGroups(): readonly VariantGroupState[];
  getDagSnapshot(): DagSnapshot | null;
  getDagSnapshotAsync(): Promise<DagSnapshot | null>;
  clear(): void;
  dispose(): void;
}

/** Creates an interactive Three.js / Babylon.js viewport runtime bound to `canvas`. */
export function createViewportRuntime(
  canvas: HTMLCanvasElement,
  initialRenderer: SceneRendererKind,
  initialProfile: ComputeProfile = "webgpu",
): ViewportRuntime {
  let activeProfile: ComputeProfile = initialProfile;
  const packerScratch = createPackerScratch();
  const pipeline = createOnDemandViewportPipeline<
    UiControlsState,
    ReturnType<typeof createPackerScratch>
  >({
    scratch: packerScratch,
    maskKnnForKMax,
    packUnprojectedCountries,
    packUnprojectedCones,
    packUnprojectedConeUvs,
    packConeColors,
    packStitchedConeColors,
    packUnprojectedCurves,
    packTerrestrialArcColors,
    filterAerialCurves,
    resolveModeCurveShape,
    packTubeFromCenterlines,
    appendEndpointSpheres,
  });

  let rendererReady: Promise<void> = Promise.resolve();
  let renderRafId = 0;
  let pendingControls: UiControlsState | null = null;
  let applyInFlight = false;
  let applyDirtyWhileInFlight = false;
  let cache: PreparedGpuSceneCache | null = null;
  let selectedCityCode: number | null = null;
  let lastControls: UiControlsState | null = null;
  let lastProjectionKey = "";
  let labelCanvas: HTMLCanvasElement | null = null;
  let labelCtx: CanvasRenderingContext2D | null = null;
  let crossSectionCityA: number | null = null;
  let crossSectionCityB: number | null = null;

  function ensureLabelOverlay(): CanvasRenderingContext2D | null {
    if (labelCtx) return labelCtx;
    const parent = canvas.parentElement;
    if (!parent || typeof document === "undefined") return null;
    if (getComputedStyle(parent).position === "static") {
      parent.style.position = "relative";
    }
    labelCanvas = document.createElement("canvas");
    labelCanvas.style.position = "absolute";
    labelCanvas.style.inset = "0";
    labelCanvas.style.width = "100%";
    labelCanvas.style.height = "100%";
    labelCanvas.style.pointerEvents = "none";
    parent.appendChild(labelCanvas);
    labelCtx = labelCanvas.getContext("2d");
    return labelCtx;
  }

  function clearLabelsOverlay(): void {
    if (labelCanvas && labelCtx) {
      labelCtx.clearRect(0, 0, labelCanvas.width, labelCanvas.height);
    }
  }

  const host = createViewportBackendHost(canvas, initialRenderer, () => {
    drawLabelsOverlay();
  });

  function drawLabelsOverlay(): void {
    const hasCrossPins =
      crossSectionCityA !== null || crossSectionCityB !== null;
    if (
      !cache ||
      !lastControls ||
      (!lastControls.visibility.labels && !hasCrossPins)
    ) {
      clearLabelsOverlay();
      return;
    }
    const ctx = ensureLabelOverlay();
    if (!ctx || !labelCanvas) return;
    const { width, height } = host.syncCanvasSize();
    if (labelCanvas.width !== width || labelCanvas.height !== height) {
      labelCanvas.width = width;
      labelCanvas.height = height;
    }
    const currentCache = cache;
    drawLabelsOverlayToCanvas({
      ctx,
      width,
      height,
      cityCount: currentCache.cityCount,
      prepared: currentCache.prepared,
      showLabels: lastControls.visibility.labels,
      crossSectionCityA,
      crossSectionCityB,
      projection: {
        start: lastControls.projectionStart,
        end: lastControls.projectionEnd,
        percent: lastControls.projectionPercent,
      },
      projectCityToScreen: (c, w, h, proj) =>
        host.projectCityToScreen(currentCache.cityNedToEcef, c, w, h, proj),
    });
  }

  function invalidateStageCaches(): void {
    pipeline.invalidate();
    lastProjectionKey = "";
  }

  async function ensureExcludedSpeedTable(
    modeCurveShapes?: Readonly<Record<number, ModeCurveShape>>,
  ): Promise<void> {
    if (!cache || !modeCurveShapes) return;
    const orch = await pipeline.getOrchestratorAsync(activeProfile);
    if (!orch) return;
    if (await syncExcludedSpeedTable(orch, cache, modeCurveShapes)) {
      pipeline.invalidate({ cones: true, curves: true });
    }
  }

  function buildExportPayload(includeCountries: boolean) {
    if (!cache || !lastControls) return null;
    const exp = pipeline.getCachedExportData();
    return {
      projection: {
        start: lastControls.projectionStart,
        end: lastControls.projectionEnd,
        percent: lastControls.projectionPercent,
      },
      zCoeff: lastControls.zCoeff,
      includeCountries,
      countries: exp.countries
        ? {
            vertices: exp.countries.vertices,
            indices: exp.countries.indices,
            uvs: exp.countries.uvs ?? new Float32Array(0),
          }
        : null,
      cones: exp.cones
        ? {
            vertices: exp.cones.vertices,
            indices: exp.cones.indices,
            uvs: exp.cones.uvs ?? new Float32Array(0),
          }
        : null,
      saddles: lastControls.coneShapeMode === "deformed" ? exp.corridors : null,
      curves: exp.curvesEcef
        ? {
            activeCurveCount: exp.curvesEcef.activeCurveCount,
            pointsPerCurve: exp.curvesEcef.pointsPerCurve,
            vertices: packUnprojectedCurves(
              Math.max(1, exp.curvesEcef.activeCurveCount),
              exp.curvesEcef.activeCurveCount,
              exp.curvesEcef.pointsPerCurve,
              exp.curvesEcef.curveCenterlineEcef,
              packerScratch,
            ),
          }
        : null,
    };
  }

  async function applyControlsNow(controls: UiControlsState): Promise<void> {
    await rendererReady;
    const adapter = host.getAdapter();
    if (!cache || !adapter) return;
    await ensureExcludedSpeedTable(controls.modeCurveShapes);

    const projection = {
      start: controls.projectionStart,
      end: controls.projectionEnd,
      percent: controls.projectionPercent,
    };
    const projKey = `${controls.projectionStart}:${controls.projectionEnd}:${controls.projectionPercent}:${controls.zCoeff}`;
    const projDirty = projKey !== lastProjectionKey;

    host.syncCameraMode(controls.cameraMode);

    const outputs = await pipeline.evaluate(
      cache,
      { ...controls, selectedCityCode } as UiControlsState & {
        selectedCityCode: number | null;
      },
      activeProfile,
    );
    if (!cache || !host.getAdapter()) return;

    lastProjectionKey = projKey;
    adapter.applyPublishedOutputs({
      countries: outputs.countries,
      cones: outputs.cones,
      corridors: outputs.corridors,
      curves: outputs.curves,
      cities: outputs.cities,
    });
    adapter.setProjection?.(projection, controls.zCoeff);
    adapter.setConeAppearance?.({
      useTexture: controls.useConeTexture,
      colorHex: controls.coneColor,
      opacity: controls.coneOpacity,
      maskUnderSaddle:
        controls.coneOpacity < 0.999 && controls.coneShapeMode === "deformed",
    });
    adapter.setSaddleAppearance?.({
      useTexture: controls.useSaddleTexture,
      colorHex: controls.saddleColor,
    });
    adapter.setCurveAppearance?.({ colorHex: controls.curveColor });
    adapter.setLighting?.({
      ambient: controls.lightAmbient,
      intensity: controls.lightIntensity,
      azimuthDeg: controls.lightAzimuthDeg,
    });
    if (projDirty) {
      host.frameDatasetCentroid(
        cache.cityCount,
        cache.cityNedToEcef,
        cache.knnBase.coneLengthMeters,
        controls,
        controls.autoFitScreen,
        true,
      );
    }
    if (!controls.visibility.labels) {
      clearLabelsOverlay();
    }
  }

  function flushPendingControls(): void {
    if (applyInFlight) {
      applyDirtyWhileInFlight = true;
      return;
    }
    const next = pendingControls;
    if (!next || !cache) return;
    lastControls = next;
    applyInFlight = true;
    void applyControlsNow(next).finally(() => {
      applyInFlight = false;
      if (applyDirtyWhileInFlight) {
        applyDirtyWhileInFlight = false;
        flushPendingControls();
      }
    });
  }

  return {
    setRenderer(kind: SceneRendererKind): void {
      if (host.getKind() === kind) return;
      rendererReady = host.ensureBackend(kind).then(() => {
        invalidateStageCaches();
        if (cache && lastControls) {
          host.frameDatasetCentroid(
            cache.cityCount,
            cache.cityNedToEcef,
            cache.knnBase.coneLengthMeters,
            lastControls,
          );
          this.renderControls(lastControls);
        }
      });
    },

    setProfile(profile: ComputeProfile): void {
      if (activeProfile === profile) return;
      activeProfile = profile;
      pipeline.invalidate({ cones: true });
      if (cache && lastControls) {
        this.renderControls(lastControls);
      }
    },

    async setDataset(
      prepared: PreparedDataset,
      geojson: unknown | null,
    ): Promise<ViewportDatasetMetrics> {
      rendererReady = host.ensureBackend(host.getKind());
      const orch = await pipeline.getOrchestratorAsync(activeProfile);
      if (!orch) {
        throw new Error("CoreOrchestrator failed to initialize");
      }
      cache = await buildPreparedGpuSceneCache(
        orch,
        prepared,
        geojson,
        buildExtrudedCountryMesh,
      );
      invalidateStageCaches();
      void rendererReady.then(() => {
        if (!cache) return;
        host.frameDatasetCentroid(
          cache.cityCount,
          cache.cityNedToEcef,
          cache.knnBase.coneLengthMeters,
          lastControls,
        );
        if (pendingControls) flushPendingControls();
      });
      return {
        coneLengthMeters: cache.knnBase.coneLengthMeters,
        coneLengthRatio: cache.knnBase.coneLengthMeters / EARTH_RADIUS_METERS,
      };
    },

    renderControls(controls: UiControlsState): void {
      pendingControls = controls;
      if (renderRafId) return;
      renderRafId = requestAnimationFrame(() => {
        renderRafId = 0;
        flushPendingControls();
      });
    },

    setSelectedCity(cityCode: number | null): void {
      if (selectedCityCode === cityCode) return;
      selectedCityCode = cityCode;
      if (lastControls) {
        this.renderControls(lastControls);
      }
    },

    focusCity(cityCode: number): void {
      if (!cache) return;
      const idx = cache.prepared.cityIndexByCode.get(cityCode);
      if (idx === undefined) return;
      host.framePoint(
        cache.cityNedToEcef[idx * 16 + 12],
        cache.cityNedToEcef[idx * 16 + 13],
        cache.cityNedToEcef[idx * 16 + 14],
        Math.max(80_000, cache.knnBase.coneLengthMeters),
        lastControls,
      );
    },

    exportModelObj(options) {
      const payload = buildExportPayload(options?.includeCountries ?? true);
      return payload ? exportSceneToZip(payload) : null;
    },

    exportModelGlb(options) {
      const payload = buildExportPayload(options?.includeCountries ?? true);
      return payload ? exportSceneToGlb(payload) : null;
    },

    clear(): void {
      cache = null;
      invalidateStageCaches();
      clearLabelsOverlay();
      host.getAdapter()?.clearPrimitives();
    },

    dispose(): void {
      if (renderRafId) {
        cancelAnimationFrame(renderRafId);
        renderRafId = 0;
      }
      cache = null;
      invalidateStageCaches();
      clearLabelsOverlay();
      labelCanvas?.remove();
      labelCanvas = null;
      labelCtx = null;
      pipeline.dispose();
      host.disposeBackend();
    },

    getMetersPerPixel: () => host.getMetersPerPixel(),

    getYearAngleMetrics(year, modeCurveShapes) {
      if (!cache) return null;
      ensureExcludedSpeedTable(modeCurveShapes);
      return computeYearAngleMetrics(cache.prepared, cache.speedTable, year);
    },

    captureCanvasPng: (scaleFactor) => host.captureCanvasPng(scaleFactor),
    getCameraSnapshot: () => host.getCameraSnapshot(),
    applyCameraSnapshot: (snap) => host.applyCameraSnapshot(snap),

    pickCityAtScreen(clientX, clientY, maxRadiusPx = 20) {
      if (!cache || !lastControls) return null;
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const { width, height } = host.syncCanvasSize();
      const projection = {
        start: lastControls.projectionStart,
        end: lastControls.projectionEnd,
        percent: lastControls.projectionPercent,
      };
      let bestIdx = -1;
      let bestDist = maxRadiusPx;
      for (let c = 0; c < cache.cityCount; c += 1) {
        const pt = host.projectCityToScreen(
          cache.cityNedToEcef,
          c,
          width,
          height,
          projection,
        );
        if (!pt) continue;
        const d = Math.hypot(pt.x - px, pt.y - py);
        if (d <= bestDist) {
          bestDist = d;
          bestIdx = c;
        }
      }
      if (bestIdx < 0) return null;
      const code = cache.prepared.cityCodes[bestIdx] ?? bestIdx;
      const name = cache.prepared.cityNames[bestIdx] ?? `#${code}`;
      return { cityIndex: bestIdx, cityCode: code, cityName: name };
    },

    setCrossSectionCities(cityAIndex, cityBIndex) {
      crossSectionCityA = cityAIndex;
      crossSectionCityB = cityBIndex;
      drawLabelsOverlay();
    },

    getCrossSectionData(
      cityAIndex,
      cityBIndex,
      year,
      coneShapeMode,
      modeCurveShapes,
      modeColors,
    ) {
      if (!cache) return null;
      ensureExcludedSpeedTable(modeCurveShapes);
      return computeViewportCrossSection({
        prepared: cache.prepared,
        cityNedToEcef: cache.cityNedToEcef,
        edgeAtlas: cache.atlas,
        speedTable: cache.speedTable,
        cityAIndex,
        cityBIndex,
        year,
        coneShapeMode,
        modeCurveShapes,
        modeColors,
      });
    },

    getVariantGroups: () =>
      pipeline.getVariantGroups(lastControls?.activeVariants),

    getDagSnapshot: () => pipeline.getDagSnapshot(),

    getDagSnapshotAsync: () => pipeline.getDagSnapshotAsync(),
  };
}
