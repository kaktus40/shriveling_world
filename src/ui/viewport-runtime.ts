/**
 * @module src/ui/viewport-runtime
 * Interactive 3D viewport runtime (`Three.js` or `Babylon.js`) with incremental
 * stage caching, `requestAnimationFrame` coalescing, and in-place vertex updates
 * for fluid year & projection-blend sliders (`L20-SCENE-ADAPTERS`, `L21-UI-SHELL`).
 */

import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import { Engine as BabylonEngine } from "@babylonjs/core/Engines/engine.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Scene as BabylonScene } from "@babylonjs/core/scene.js";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { computeConeGeometry } from "../compute/generators/cone-geometry/generator.js";
import { computeConeLengthAndKnnBase } from "../compute/generators/cone-length-knn-base/generator.js";
import { buildConeTopology } from "../compute/generators/cone-topology/generator.js";
import {
  computeCountryExtrusion,
  packTopologyVerticesToLonLat,
} from "../compute/generators/country-extrusion/generator.js";
import { computeCurveBaseControls } from "../compute/generators/curve-base-controls/generator.js";
import { computeCurveGeometry } from "../compute/generators/curve-geometry/generator.js";
import { computeCurveHeightPrecompute } from "../compute/generators/curve-height-precompute/generator.js";
import { buildCurveTopology } from "../compute/generators/curve-topology/generator.js";
import { buildEdgeTransportAtlas } from "../compute/generators/edge-transport-atlas/generator.js";
import { regroupKnnBySectorCount } from "../compute/generators/knn-topology-regroup/generator.js";
import { computeRawCones } from "../compute/generators/raw-cones/generator.js";
import { computeSpeedAlphaTable } from "../compute/generators/speed-alpha-table/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../compute/generators/static-city-matrices/generator.js";
import type { ComputeProfile, SceneRendererKind } from "../contracts/index.js";
import type { PreparedDataset } from "../core/data/preparation.js";
import {
  buildContourNVectors,
  type CountryMeshTopology,
  tessellateContours,
} from "../geometry/spherical.js";
import { ecefToSceneCoords, type SceneAdapter } from "../scene/adapter.js";
import { createBabylonSceneAdapter } from "../scene/babylon/index.js";
import { createThreeSceneAdapter } from "../scene/three/index.js";
import { createGpuO7Runner } from "./gpu-o7-runner.js";
import type { UiControlsState } from "./shell-state.js";

const AZIMUTH_SAMPLES = 72;
const CURVE_POINTS = 12;

interface PreparedGpuSceneCache {
  readonly prepared: PreparedDataset;
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array;
  readonly knnBase: ReturnType<typeof computeConeLengthAndKnnBase>;
  readonly speedTable: ReturnType<typeof computeSpeedAlphaTable>;
  readonly atlas: ReturnType<typeof buildEdgeTransportAtlas>;
  readonly coneTopo: ReturnType<typeof buildConeTopology>;
  readonly baseControls: ReturnType<typeof computeCurveBaseControls>;
  readonly curveHeights: ReturnType<typeof computeCurveHeightPrecompute>;
  readonly tPaysInf: Float32Array;
  readonly countryTopo: CountryMeshTopology | null;
  readonly countryInputVertices: Float32Array | null;
}

/** Interactive 3D viewport controller bound to a `<canvas>`. */
export interface ViewportRuntime {
  setRenderer(kind: SceneRendererKind): void;
  setProfile(profile: ComputeProfile): void;
  setDataset(prepared: PreparedDataset, geojson: unknown | null): void;
  renderControls(controls: UiControlsState): void;
  focusCity(cityCode: number): void;
  clear(): void;
  dispose(): void;
}

/**
 * Creates a lazy 3D viewport runtime managing Three.js or Babylon.js rendering.
 */
export function createViewportRuntime(
  canvas: HTMLCanvasElement,
  initialRenderer: SceneRendererKind,
  initialProfile: ComputeProfile = "webgpu",
): ViewportRuntime {
  let activeKind: SceneRendererKind = initialRenderer;
  let activeProfile: ComputeProfile = initialProfile;
  const gpuO7 = createGpuO7Runner();
  let threeRenderer: THREE.WebGLRenderer | null = null;
  let threeScene: THREE.Scene | null = null;
  let threeCamera: THREE.PerspectiveCamera | null = null;
  let threeControls: OrbitControls | null = null;

  let babylonEngine: BabylonEngine | null = null;
  let babylonScene: BabylonScene | null = null;
  let babylonCamera: ArcRotateCamera | null = null;

  let adapter: SceneAdapter | null = null;
  let rafId = 0;
  let renderRafId = 0;
  let pendingControls: UiControlsState | null = null;
  let applyInFlight = false;
  let applyDirtyWhileInFlight = false;
  let cache: PreparedGpuSceneCache | null = null;
  let lastControls: UiControlsState | null = null;

  // Incremental stage caches for fluid year & projection-blend sliders
  let cachedKnnSectorCount = -1;
  let cachedKnnSelected: Int32Array | null = null;

  let cachedCountryExtrusion = Number.NaN;
  let cachedCountryExtrudedLonLat: Float32Array | null = null;

  let cachedConesKey = "";
  let cachedConesEcef: {
    coneFinalEcef: Float32Array;
    coneUvs: Float32Array;
  } | null = null;
  let reusableConeUnprojected: Float32Array | null = null;

  let cachedCurvesKey = "";
  let cachedCurvesEcef: {
    activeCurveCount: number;
    curveCenterlineEcef: Float32Array;
    curveIndexBuffer: Uint32Array;
  } | null = null;
  let reusableCurveUnprojected: Float32Array | null = null;

  let lastProjectionKey = "";
  let lastVisibilityKey = "";
  let cachedCountriesProjected: {
    vertices: Float32Array;
    indices: Uint32Array;
    uvs: Float32Array;
    gpuProjected?: boolean;
    isLonLat?: boolean;
  } | null = null;
  let cachedConesProjected: {
    vertices: Float32Array;
    indices: Uint32Array;
    uvs: Float32Array;
    gpuProjected?: boolean;
  } | null = null;
  let cachedCurvesProjected: {
    vertices: Float32Array;
    indices: Uint32Array;
    drawIndexCount?: number;
    gpuProjected?: boolean;
    isLineList?: boolean;
  } | null = null;

  function invalidateStageCaches(): void {
    cachedKnnSectorCount = -1;
    cachedKnnSelected = null;
    cachedCountryExtrusion = Number.NaN;
    cachedCountryExtrudedLonLat = null;
    cachedConesKey = "";
    cachedConesEcef = null;
    reusableConeUnprojected = null;
    cachedCurvesKey = "";
    cachedCurvesEcef = null;
    reusableCurveUnprojected = null;
    lastProjectionKey = "";
    lastVisibilityKey = "";
    cachedCountriesProjected = null;
    cachedConesProjected = null;
    cachedCurvesProjected = null;
  }

  function stopLoop(): void {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (renderRafId) {
      cancelAnimationFrame(renderRafId);
      renderRafId = 0;
    }
  }

  function disposeBackend(): void {
    stopLoop();
    adapter?.dispose();
    adapter = null;
    threeControls?.dispose();
    threeControls = null;
    threeRenderer?.dispose();
    threeRenderer = null;
    threeScene = null;
    threeCamera = null;
    babylonScene?.dispose();
    babylonScene = null;
    babylonEngine?.dispose();
    babylonEngine = null;
    babylonCamera = null;
  }

  function syncCanvasSize(): { width: number; height: number } {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(
      1,
      Math.floor(rect.width || canvas.clientWidth || 800),
    );
    const height = Math.max(
      1,
      Math.floor(rect.height || canvas.clientHeight || 600),
    );
    return { width, height };
  }

  function ensureBackend(kind: SceneRendererKind): void {
    if (adapter && activeKind === kind) return;
    disposeBackend();
    activeKind = kind;
    const { width, height } = syncCanvasSize();

    if (kind === "three") {
      threeRenderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      threeRenderer.setSize(width, height, false);
      threeScene = new THREE.Scene();
      threeScene.background = new THREE.Color(0x0f172a);
      threeCamera = new THREE.PerspectiveCamera(45, width / height, 100, 1e8);
      threeCamera.position.set(0, 0, EARTH_RADIUS_METERS * 2.5);
      threeControls = new OrbitControls(threeCamera, canvas);
      threeControls.enableDamping = true;
      adapter = createThreeSceneAdapter(threeScene);
      adapter.resetScene();

      const tick = () => {
        if (!threeRenderer || !threeScene || !threeCamera || !threeControls) {
          return;
        }
        const sz = syncCanvasSize();
        if (
          threeRenderer.domElement.width !== sz.width ||
          threeRenderer.domElement.height !== sz.height
        ) {
          threeRenderer.setSize(sz.width, sz.height, false);
          threeCamera.aspect = sz.width / sz.height;
          threeCamera.updateProjectionMatrix();
        }
        threeControls.update();
        threeRenderer.render(threeScene, threeCamera);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return;
    }

    babylonEngine = new BabylonEngine(canvas, true);
    babylonScene = new BabylonScene(babylonEngine);
    babylonCamera = new ArcRotateCamera(
      "sw-camera",
      -Math.PI / 2,
      Math.PI / 3,
      EARTH_RADIUS_METERS * 2.5,
      Vector3.Zero(),
      babylonScene,
    );
    babylonCamera.minZ = 100;
    babylonCamera.maxZ = 1e8;
    babylonCamera.attachControl(canvas, true);
    adapter = createBabylonSceneAdapter(babylonScene);
    adapter.resetScene();

    babylonEngine.runRenderLoop(() => {
      babylonScene?.render();
    });
  }

  function framePoint(x: number, y: number, z: number, distance: number): void {
    const sceneVec = ecefToSceneCoords(new Float32Array([x, y, z]));
    const tx = sceneVec[0];
    const ty = sceneVec[1];
    const tz = sceneVec[2];

    if (threeCamera && threeControls) {
      threeControls.target.set(tx, ty, tz);
      const len = Math.hypot(tx, ty, tz) || 1;
      threeCamera.position.set(
        tx + (tx / len) * distance,
        ty + (ty / len) * distance,
        tz + (tz / len) * distance,
      );
      threeControls.update();
    } else if (babylonCamera) {
      babylonCamera.setTarget(new Vector3(tx, ty, tz));
      babylonCamera.radius = distance;
    }
  }

  function frameDatasetCentroid(): void {
    if (!cache || cache.cityCount === 0) return;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let c = 0; c < cache.cityCount; c += 1) {
      sx += cache.cityNedToEcef[c * 16 + 12];
      sy += cache.cityNedToEcef[c * 16 + 13];
      sz += cache.cityNedToEcef[c * 16 + 14];
    }
    const cx = sx / cache.cityCount;
    const cy = sy / cache.cityCount;
    const cz = sz / cache.cityCount;
    const dist = Math.max(250_000, cache.knnBase.coneLengthMeters * 4);
    framePoint(cx, cy, cz, dist);
  }

  function packUnprojectedCones(
    cityCount: number,
    cityNedToEcef: Float64Array,
    coneFinalEcef: Float32Array,
  ): Float32Array {
    const vertsPerCity = AZIMUTH_SAMPLES + 1;
    const needed = cityCount * vertsPerCity * 3;
    if (!reusableConeUnprojected || reusableConeUnprojected.length !== needed) {
      reusableConeUnprojected = new Float32Array(needed);
    }
    const out = reusableConeUnprojected;
    for (let c = 0; c < cityCount; c += 1) {
      const baseV = c * vertsPerCity;
      out[baseV * 3 + 0] = cityNedToEcef[c * 16 + 12];
      out[baseV * 3 + 1] = cityNedToEcef[c * 16 + 13];
      out[baseV * 3 + 2] = cityNedToEcef[c * 16 + 14];
      for (let a = 0; a < AZIMUTH_SAMPLES; a += 1) {
        const src = (c * AZIMUTH_SAMPLES + a) * 4;
        const dst = (baseV + 1 + a) * 3;
        out[dst + 0] = coneFinalEcef[src + 0];
        out[dst + 1] = coneFinalEcef[src + 1];
        out[dst + 2] = coneFinalEcef[src + 2];
      }
    }
    return out;
  }

  function packUnprojectedCurves(
    maxCurves: number,
    activeCurveCount: number,
    curveCenterlineEcef: Float32Array,
    mode: UiControlsState["curveRenderMode"],
  ): Float32Array {
    const vertsPerSample = mode === "polyline" ? 1 : 2;
    const needed = maxCurves * CURVE_POINTS * vertsPerSample * 3;
    if (
      !reusableCurveUnprojected ||
      reusableCurveUnprojected.length !== needed
    ) {
      reusableCurveUnprojected = new Float32Array(needed);
    }
    const out = reusableCurveUnprojected;
    if (mode === "polyline") {
      const count = activeCurveCount * CURVE_POINTS;
      for (let i = 0; i < count; i += 1) {
        out[i * 3 + 0] = curveCenterlineEcef[i * 4 + 0];
        out[i * 3 + 1] = curveCenterlineEcef[i * 4 + 1];
        out[i * 3 + 2] = curveCenterlineEcef[i * 4 + 2];
      }
      return out;
    }
    const halfW = 500;
    for (let c = 0; c < activeCurveCount; c += 1) {
      for (let s = 0; s < CURVE_POINTS; s += 1) {
        const idx = c * CURVE_POINTS + s;
        const cx = curveCenterlineEcef[idx * 4 + 0];
        const cy = curveCenterlineEcef[idx * 4 + 1];
        const cz = curveCenterlineEcef[idx * 4 + 2];
        const nextIdx = c * CURVE_POINTS + Math.min(CURVE_POINTS - 1, s + 1);
        const prevIdx = c * CURVE_POINTS + Math.max(0, s - 1);
        const tx =
          curveCenterlineEcef[nextIdx * 4 + 0] -
          curveCenterlineEcef[prevIdx * 4 + 0];
        const ty =
          curveCenterlineEcef[nextIdx * 4 + 1] -
          curveCenterlineEcef[prevIdx * 4 + 1];
        const tz =
          curveCenterlineEcef[nextIdx * 4 + 2] -
          curveCenterlineEcef[prevIdx * 4 + 2];
        let sx = ty * cz - tz * cy;
        let sy = tz * cx - tx * cz;
        let sz = tx * cy - ty * cx;
        const sLen = Math.hypot(sx, sy, sz) || 1;
        sx = (sx / sLen) * halfW;
        sy = (sy / sLen) * halfW;
        sz = (sz / sLen) * halfW;
        const dst = (c * CURVE_POINTS + s) * 6;
        out[dst + 0] = cx - sx;
        out[dst + 1] = cy - sy;
        out[dst + 2] = cz - sz;
        out[dst + 3] = cx + sx;
        out[dst + 4] = cy + sy;
        out[dst + 5] = cz + sz;
      }
    }
    return out;
  }

  async function applyControlsNow(controls: UiControlsState): Promise<void> {
    if (!cache || !adapter) return;
    const {
      prepared,
      cityCount,
      cityNedToEcef,
      knnBase,
      speedTable,
      atlas,
      coneTopo,
      baseControls,
      curveHeights,
      tPaysInf,
      countryTopo,
      countryInputVertices,
    } = cache;

    const projection = {
      start: controls.projectionStart,
      end: controls.projectionEnd,
      percent: controls.projectionPercent,
    };
    const projKey = `${controls.projectionStart}:${controls.projectionEnd}:${controls.projectionPercent}`;
    const projDirty = projKey !== lastProjectionKey;
    const visKey = `${controls.visibility.countries}:${controls.visibility.cones}:${controls.visibility.curves}`;
    const visDirty = visKey !== lastVisibilityKey;
    const yearIndex = Math.max(
      0,
      Math.min(
        prepared.yearSpan.yearCount - 1,
        controls.year - prepared.yearSpan.firstYear,
      ),
    );

    const extDirty = controls.countryExtrusion !== cachedCountryExtrusion;
    const conesKey = `${yearIndex}:${controls.coneSectorCount}:${controls.kSelectedNeighbor}:${activeProfile}`;
    const conesDirty = conesKey !== cachedConesKey;
    const curvesKey = `${yearIndex}:${controls.curveRenderMode}`;
    const curvesDirty = curvesKey !== cachedCurvesKey;

    if (
      projDirty &&
      !visDirty &&
      !extDirty &&
      !conesDirty &&
      !curvesDirty &&
      (!controls.visibility.countries || cachedCountriesProjected !== null) &&
      (!controls.visibility.cones || cachedConesProjected !== null) &&
      (!controls.visibility.curves || cachedCurvesProjected !== null)
    ) {
      lastProjectionKey = projKey;
      adapter.setProjection?.(projection);
      return;
    }

    if (controls.visibility.countries && countryTopo && countryInputVertices) {
      if (extDirty || !cachedCountryExtrudedLonLat) {
        const ext = computeCountryExtrusion({
          vertexCount: countryTopo.vertexCount,
          countryInputVertices,
          extrusion: controls.countryExtrusion,
        });
        cachedCountryExtrudedLonLat = ext.countryExtrudedLonLat;
        cachedCountryExtrusion = controls.countryExtrusion;
      }
      if (extDirty || !cachedCountriesProjected) {
        cachedCountriesProjected = {
          vertices: cachedCountryExtrudedLonLat,
          indices: countryTopo.indices,
          uvs: countryTopo.uvs,
          gpuProjected: true,
          isLonLat: true,
        };
      }
    }

    if (controls.visibility.cones && cityCount > 0) {
      if (
        controls.coneSectorCount !== cachedKnnSectorCount ||
        !cachedKnnSelected
      ) {
        const knnRegroup = regroupKnnBySectorCount({
          cityCount,
          neighborLimit: knnBase.neighborLimit,
          neighborIndexes: knnBase.neighborIndexes,
          neighborDistancesRadians: knnBase.neighborDistancesRadians,
          neighborAzimuthBits: knnBase.neighborAzimuthBits,
          neighborCounts: knnBase.neighborCounts,
          coneSectorCount: controls.coneSectorCount,
        });
        cachedKnnSelected = knnRegroup.knnSelectedBySector;
        cachedKnnSectorCount = controls.coneSectorCount;
      }
      if (conesDirty || !cachedConesEcef) {
        const raw = computeRawCones({
          cityCount,
          cityNedToEcef,
          annualGlobals: speedTable.annualGlobals,
          modeAlpha: speedTable.modeAlpha,
          modeCount: speedTable.modeCount,
          yearIndex,
          year: controls.year,
          edgeRangesByCity: atlas.edgeRangesByCity,
          terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
          terrestrialYearBegin: atlas.terrestrialYearBegin,
          terrestrialYearEnd: atlas.terrestrialYearEnd,
          terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
          coneLengthMeters: knnBase.coneLengthMeters,
          attenuationRadians: Math.PI / 9,
          azimuthSampleCount: AZIMUTH_SAMPLES,
        });
        const tConesMeters = await gpuO7.run(activeProfile, {
          cityCount,
          cityNedToEcef,
          rawConeRimEcef: raw.rawConeRimEcef,
          knnSelectedBySector: cachedKnnSelected,
          neighborLimit: knnBase.neighborLimit,
          kSelectedNeighbor: controls.kSelectedNeighbor,
          azimuthSampleCount: AZIMUTH_SAMPLES,
        });
        if (!cache || !adapter) return;
        const geom = computeConeGeometry({
          cityCount,
          azimuthSampleCount: AZIMUTH_SAMPLES,
          cityNedToEcef,
          rawConeRimEcef: raw.rawConeRimEcef,
          coneAlphaByRay: raw.coneAlphaByRay,
          tConesMeters,
          tPaysRadians: tPaysInf,
          coneRestrictionMode: "cones-only",
        });
        cachedConesEcef = {
          coneFinalEcef: geom.coneFinalEcef,
          coneUvs: geom.coneUvs,
        };
        cachedConesKey = conesKey;
      }
      if (conesDirty || !cachedConesProjected) {
        cachedConesProjected = {
          vertices: packUnprojectedCones(
            cityCount,
            cityNedToEcef,
            cachedConesEcef.coneFinalEcef,
          ),
          indices: coneTopo.coneIndexBuffer,
          uvs: cachedConesEcef.coneUvs,
          gpuProjected: true,
        };
      }
    }

    if (controls.visibility.curves && atlas.curveEdgeCount > 0) {
      if (curvesDirty || !cachedCurvesEcef) {
        const curveTopo = buildCurveTopology({
          maxCurves: atlas.curveEdgeCount,
          pointsPerCurve: CURVE_POINTS,
          radialSegments: 4,
          curveRenderMode: controls.curveRenderMode,
        });
        const geom = computeCurveGeometry({
          curveEdgeCount: atlas.curveEdgeCount,
          yearCount: prepared.yearSpan.yearCount,
          yearIndex,
          pointsPerCurve: CURVE_POINTS,
          curveBaseControls: baseControls.curveBaseControls,
          curveHeightByEdgeYear: curveHeights.curveHeightByEdgeYear,
          bernsteinWeights: curveTopo.bernsteinWeights,
        });
        cachedCurvesEcef = {
          activeCurveCount: geom.activeCurveCount,
          curveCenterlineEcef: geom.curveCenterlineEcef,
          curveIndexBuffer: curveTopo.curveIndexBuffer,
        };
        cachedCurvesKey = curvesKey;
      }
      if (curvesDirty || !cachedCurvesProjected) {
        const idxCount =
          controls.curveRenderMode === "polyline"
            ? cachedCurvesEcef.activeCurveCount * (CURVE_POINTS - 1) * 2
            : cachedCurvesEcef.activeCurveCount * (CURVE_POINTS - 1) * 6;
        cachedCurvesProjected = {
          vertices: packUnprojectedCurves(
            atlas.curveEdgeCount,
            cachedCurvesEcef.activeCurveCount,
            cachedCurvesEcef.curveCenterlineEcef,
            controls.curveRenderMode,
          ),
          indices: cachedCurvesEcef.curveIndexBuffer,
          drawIndexCount: idxCount,
          gpuProjected: true,
          isLineList: controls.curveRenderMode === "polyline",
        };
      }
    }

    lastProjectionKey = projKey;
    lastVisibilityKey = visKey;
    adapter.applyPublishedOutputs({
      countries: controls.visibility.countries
        ? (cachedCountriesProjected ?? undefined)
        : undefined,
      cones: controls.visibility.cones
        ? (cachedConesProjected ?? undefined)
        : undefined,
      curves: controls.visibility.curves
        ? (cachedCurvesProjected ?? undefined)
        : undefined,
    });
    adapter.setProjection?.(projection);
  }

  function flushPendingControls(): void {
    if (applyInFlight) {
      applyDirtyWhileInFlight = true;
      return;
    }
    const next = pendingControls;
    if (!next || !cache || !adapter) return;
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
      if (activeKind === kind) return;
      ensureBackend(kind);
      invalidateStageCaches();
      if (cache && lastControls) {
        frameDatasetCentroid();
        this.renderControls(lastControls);
      }
    },

    setProfile(profile: ComputeProfile): void {
      if (activeProfile === profile) return;
      activeProfile = profile;
      cachedConesKey = "";
      if (cache && lastControls) {
        this.renderControls(lastControls);
      }
    },

    setDataset(prepared: PreparedDataset, geojson: unknown | null): void {
      ensureBackend(activeKind);
      const cityCount = prepared.cityCodes.length;
      const cityNedToEcef = buildStaticCityMatrices(
        prepared.cityLonLatRadians,
        EARTH_RADIUS_METERS,
      );
      const knnBase = computeConeLengthAndKnnBase(cityNedToEcef, {
        earthRadiusMeters: EARTH_RADIUS_METERS,
      });

      const modes = Array.from(prepared.modeCodes).map((code, i) => ({
        code,
        terrestrial: prepared.modeTerrestrialFlags[i] === 1,
      }));
      const speedSeries = Array.from(prepared.modeSpeedSeries.entries()).map(
        ([modeDenseIndex, points]) => ({ modeDenseIndex, points }),
      );
      const speedTable = computeSpeedAlphaTable({
        firstYear: prepared.yearSpan.firstYear,
        lastYear: prepared.yearSpan.lastYear,
        roadModeDenseIndex: prepared.roadDenseIndex,
        modes,
        speedSeries,
      });

      const edges = new Array(prepared.edgeOriginIndexes.length);
      for (let e = 0; e < edges.length; e += 1) {
        edges[e] = {
          originIndex: prepared.edgeOriginIndexes[e],
          destIndex: prepared.edgeDestIndexes[e],
          modeDenseIndex: prepared.edgeModeDenseIndexes[e],
          eYearBegin: prepared.edgeYearBegins[e],
          eYearEnd: prepared.edgeYearEnds[e],
        };
      }
      const atlas = buildEdgeTransportAtlas({
        cityCount,
        cityNedToEcef,
        modeTerrestrial: prepared.modeTerrestrialFlags,
        edges,
      });
      const coneTopo = buildConeTopology({
        cityCount,
        azimuthSampleCount: AZIMUTH_SAMPLES,
      });
      const baseControls = computeCurveBaseControls({
        curveEdgeCount: atlas.curveEdgeCount,
        curveOriginIndexes: atlas.curveOriginIndexes,
        curveDestIndexes: atlas.curveDestIndexes,
        cityNedToEcef,
      });
      const curveHeights = computeCurveHeightPrecompute({
        curveEdgeCount: atlas.curveEdgeCount,
        curveYearBegin: atlas.curveYearBegin,
        curveYearEnd: atlas.curveYearEnd,
        curveModeDenseIndexes: atlas.curveModeDenseIndexes,
        curveThetaRadians: atlas.curveThetaRadians,
        curveBaseControls: baseControls.curveBaseControls,
        annualGlobals: speedTable.annualGlobals,
        modeSpeedMps: speedTable.modeSpeedMps,
        modeCount: speedTable.modeCount,
        firstYear: prepared.yearSpan.firstYear,
        lastYear: prepared.yearSpan.lastYear,
      });

      let countryTopo: CountryMeshTopology | null = null;
      let countryInputVertices: Float32Array | null = null;
      if (geojson) {
        const contours = buildContourNVectors(geojson, {
          maxSegmentRad: 0.05,
        });
        countryTopo = tessellateContours(contours, { spacingRadians: 0.02 });
        countryInputVertices = packTopologyVerticesToLonLat(
          countryTopo.vertices,
        );
      }

      cache = {
        prepared,
        cityCount,
        cityNedToEcef,
        knnBase,
        speedTable,
        atlas,
        coneTopo,
        baseControls,
        curveHeights,
        tPaysInf: new Float32Array(cityCount * 360).fill(Math.PI / 2),
        countryTopo,
        countryInputVertices,
      };
      invalidateStageCaches();
      frameDatasetCentroid();
    },

    renderControls(controls: UiControlsState): void {
      pendingControls = controls;
      if (renderRafId) return;
      renderRafId = requestAnimationFrame(() => {
        renderRafId = 0;
        flushPendingControls();
      });
    },

    focusCity(cityCode: number): void {
      if (!cache) return;
      const idx = cache.prepared.cityIndexByCode.get(cityCode);
      if (idx === undefined) return;
      const x = cache.cityNedToEcef[idx * 16 + 12];
      const y = cache.cityNedToEcef[idx * 16 + 13];
      const z = cache.cityNedToEcef[idx * 16 + 14];
      framePoint(x, y, z, Math.max(80_000, cache.knnBase.coneLengthMeters));
    },

    clear(): void {
      cache = null;
      invalidateStageCaches();
      adapter?.clearPrimitives();
    },

    dispose(): void {
      cache = null;
      invalidateStageCaches();
      gpuO7.dispose();
      disposeBackend();
    },
  };
}
