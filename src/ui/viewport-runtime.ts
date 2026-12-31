/**
 * @module src/ui/viewport-runtime
 * Interactive 3D viewport runtime (`Three.js` or `Babylon.js`) with incremental
 * stage caching, `requestAnimationFrame` coalescing, and in-place vertex updates
 * for fluid year & projection-blend sliders (`L20-SCENE-ADAPTERS`, `L21-UI-SHELL`).
 */

import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import type { Camera } from "@babylonjs/core/Cameras/camera.js";
import type { Engine as BabylonEngine } from "@babylonjs/core/Engines/engine.js";
import type { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { Scene as BabylonScene } from "@babylonjs/core/scene.js";
import type * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { computeBorderRaycastTpays } from "../compute/generators/border-raycast-tpays/generator.js";
import { computeConeGeometry } from "../compute/generators/cone-geometry/generator.js";
import { computeConeIntersectionsExhaustive } from "../compute/generators/cone-intersections-exhaustive/generator.js";
import exhaustiveManifest from "../compute/generators/cone-intersections-exhaustive/manifest.json" with {
  type: "json",
};
import { computeConeIntersectionsO7 } from "../compute/generators/cone-intersections-o7/generator.js";
import o7Manifest from "../compute/generators/cone-intersections-o7/manifest.json" with {
  type: "json",
};
import { computeConeLengthAndKnnBase } from "../compute/generators/cone-length-knn-base/generator.js";
import { computeConeSeamStitch } from "../compute/generators/cone-seam-stitch/generator.js";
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
import { computeTerrestrialArcs } from "../compute/generators/terrestrial-arcs/generator.js";
import {
  computeConeSaddleOcclusionMask,
  computeTerrestrialCorridorSurface,
} from "../compute/generators/terrestrial-corridor-surface/generator.js";
import { computeTimeSpaceAnamorphosis } from "../compute/generators/time-space-anamorphosis/generator.js";
import mdsManifest from "../compute/generators/time-space-anamorphosis/manifest.json" with {
  type: "json",
};
import { computeAzimuthalTimeSpaceAnamorphosis } from "../compute/generators/time-space-anamorphosis-azimuthal/generator.js";
import azimuthalManifest from "../compute/generators/time-space-anamorphosis-azimuthal/manifest.json" with {
  type: "json",
};
import type {
  ComputeProfile,
  GeneratorManifest,
  SceneRendererKind,
  SceneTexturesConfig,
  VariantGroupState,
} from "../contracts/index.js";
import type { PreparedDataset } from "../core/data/preparation.js";
import { extractVariantGroups } from "../core/orchestrator/dag.js";
import {
  blendEcefPoint,
  projectLonLatHeight,
} from "../geometry/projections.js";
import {
  buildContourNVectors,
  type CountryMeshTopology,
  computeCityContourIndexes,
  tessellateContours,
} from "../geometry/spherical.js";
import { ecefToSceneCoords, type SceneAdapter } from "../scene/adapter.js";
import type { CameraSnapshot } from "./article-preset.js";
import {
  type CrossSection2DResult,
  computeCrossSection2D,
} from "./cross-section.js";
import { exportSceneToGlb } from "./glb-exporter.js";
import { createGpuO7Runner } from "./gpu-o7-runner.js";
import { exportSceneToZip } from "./obj-exporter.js";
import {
  type CameraMode,
  type ConeShapeMode,
  getDefaultModeColor,
  type ModeCurveShape,
  type ProjectionKind,
  type UiControlsState,
} from "./shell-state.js";

function maskKnnForKMax(
  knnSelectedBySector: Int32Array,
  cityCount: number,
  neighborLimit: number,
  kMax: number,
  scratch?: Int32Array | null,
): { knn: Int32Array; scratch: Int32Array | null } {
  if (kMax >= neighborLimit) {
    return { knn: knnSelectedBySector, scratch: scratch ?? null };
  }
  const out =
    scratch && scratch.length === knnSelectedBySector.length
      ? scratch
      : new Int32Array(knnSelectedBySector.length);
  out.set(knnSelectedBySector);
  for (let c = 0; c < cityCount; c += 1) {
    const base = c * neighborLimit;
    for (let k = kMax; k < neighborLimit; k += 1) {
      out[base + k] = -1;
    }
  }
  return { knn: out, scratch: out };
}

interface ExtrudedCountryCache {
  readonly vertexCount: number;
  readonly countryInputVertices: Float32Array;
  readonly indices: Uint32Array;
  readonly uvs: Float32Array;
}

function buildExtrudedCountryMesh(
  topo: CountryMeshTopology,
): ExtrudedCountryCache {
  const vCount = topo.vertexCount;
  const baseLonLat = packTopologyVerticesToLonLat(topo.vertices);
  const countryInputVertices = new Float32Array(vCount * 2 * 4);
  for (let i = 0; i < vCount; i += 1) {
    const b = i * 4;
    const lon = baseLonLat[b + 0];
    const lat = baseLonLat[b + 1];
    // Top surface (h = 0, isExtruded = 0)
    countryInputVertices[b + 0] = lon;
    countryInputVertices[b + 1] = lat;
    countryInputVertices[b + 2] = 0;
    countryInputVertices[b + 3] = 0;
    // Bottom surface (extrudes inward toward center, isExtruded = 1)
    const b2 = (vCount + i) * 4;
    countryInputVertices[b2 + 0] = lon;
    countryInputVertices[b2 + 1] = lat;
    countryInputVertices[b2 + 2] = 0;
    countryInputVertices[b2 + 3] = 1;
  }

  const uvs = new Float32Array(vCount * 2 * 2);
  uvs.set(topo.uvs, 0);
  uvs.set(topo.uvs, vCount * 2);

  // Collect boundary edges (edges belonging to a single triangle) for lateral walls
  const edgeCounts = new Map<number, { count: number; a: number; b: number }>();
  const addEdge = (a: number, b: number) => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * vCount + hi;
    const entry = edgeCounts.get(key);
    if (entry) {
      entry.count += 1;
    } else {
      edgeCounts.set(key, { count: 1, a, b });
    }
  };
  for (let t = 0; t < topo.indices.length; t += 3) {
    const i0 = topo.indices[t];
    const i1 = topo.indices[t + 1];
    const i2 = topo.indices[t + 2];
    addEdge(i0, i1);
    addEdge(i1, i2);
    addEdge(i2, i0);
  }

  const wallEdges: [number, number][] = [];
  for (const entry of edgeCounts.values()) {
    if (entry.count === 1) {
      wallEdges.push([entry.a, entry.b]);
    }
  }

  const triIndicesCount = topo.indices.length;
  const indices = new Uint32Array(triIndicesCount * 2 + wallEdges.length * 6);
  indices.set(topo.indices, 0);
  for (let t = 0; t < triIndicesCount; t += 3) {
    indices[triIndicesCount + t + 0] = topo.indices[t + 0] + vCount;
    indices[triIndicesCount + t + 1] = topo.indices[t + 2] + vCount;
    indices[triIndicesCount + t + 2] = topo.indices[t + 1] + vCount;
  }
  let writeIdx = triIndicesCount * 2;
  for (let w = 0; w < wallEdges.length; w += 1) {
    const [a, b] = wallEdges[w];
    const aBot = a + vCount;
    const bBot = b + vCount;
    indices[writeIdx++] = a;
    indices[writeIdx++] = b;
    indices[writeIdx++] = aBot;
    indices[writeIdx++] = b;
    indices[writeIdx++] = bBot;
    indices[writeIdx++] = aBot;
  }

  return {
    vertexCount: vCount * 2,
    countryInputVertices,
    indices,
    uvs,
  };
}

interface PreparedGpuSceneCache {
  readonly prepared: PreparedDataset;
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array;
  readonly knnBase: ReturnType<typeof computeConeLengthAndKnnBase>;
  speedTable: ReturnType<typeof computeSpeedAlphaTable>;
  readonly speedInput: {
    readonly modes: { code: number; terrestrial: boolean }[];
    readonly speedSeries: readonly {
      modeDenseIndex: number;
      points: readonly { year: number; speedKph: number }[];
    }[];
    readonly activeYearsByMode: { startYear: number; endYear: number }[];
  };
  excludedModesKey: string;
  readonly atlas: ReturnType<typeof buildEdgeTransportAtlas>;
  readonly baseControls: ReturnType<typeof computeCurveBaseControls>;
  curveHeights: ReturnType<typeof computeCurveHeightPrecompute>;
  readonly tPaysInf: Float32Array;
  readonly countryMesh: ExtrudedCountryCache | null;
}

export interface ViewportDatasetMetrics {
  readonly coneLengthMeters: number;
  readonly coneLengthRatio: number;
}

export interface YearAngleModeSpeed {
  readonly code: number;
  readonly name: string;
  readonly terrestrial: boolean;
  readonly isRoad: boolean;
  readonly active: boolean;
  readonly speedKph: number | null;
  readonly alphaDeg: number | null;
}

export interface YearAngleMetrics {
  readonly year: number;
  readonly roadAlphaRadians: number;
  readonly vMaxKph: number;
  readonly vRoadKph: number;
  readonly modeSpeeds: readonly YearAngleModeSpeed[];
}

/** Interactive 3D viewport controller bound to a `<canvas>`. */
export interface ViewportRuntime {
  setRenderer(kind: SceneRendererKind): void;
  setProfile(profile: ComputeProfile): void;
  setDataset(
    prepared: PreparedDataset,
    geojson: unknown | null,
  ): ViewportDatasetMetrics;
  getYearAngleMetrics(
    year: number,
    modeCurveShapes?: Readonly<Record<number, ModeCurveShape>>,
  ): YearAngleMetrics | null;
  getMetersPerPixel(): number;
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
  benchmarkConeVariants(controls: UiControlsState): Promise<{
    o7Ms: number;
    exhaustiveMs: number;
    maxDiffMeters: number;
  } | null>;
  renderControls(controls: UiControlsState): void;
  focusCity(cityCode: number): void;
  exportModelObj(options?: { includeCountries?: boolean }): Uint8Array | null;
  exportModelGlb(options?: { includeCountries?: boolean }): Uint8Array | null;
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
  let threePerspectiveCamera: THREE.PerspectiveCamera | null = null;
  let threeOrthoCamera: THREE.OrthographicCamera | null = null;
  let threeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera | null =
    null;
  let threeControls: OrbitControls | null = null;
  let threeNs: typeof THREE | null = null;
  let activeCameraMode: CameraMode = "orthographic";

  let babylonEngine: BabylonEngine | null = null;
  let babylonScene: BabylonScene | null = null;
  let babylonCamera: ArcRotateCamera | null = null;
  let babylonCameraConst: typeof Camera | null = null;
  let babylonVector3: typeof Vector3 | null = null;
  let babylonMatrix: typeof Matrix | null = null;
  let rendererReady: Promise<void> = Promise.resolve();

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
  let reusableKnnMasked: Int32Array | null = null;
  let cachedConeFacetCount = -1;
  let cachedConeTopo: ReturnType<typeof buildConeTopology> | null = null;

  let cachedCountryExtrusion = Number.NaN;
  let cachedCountryExtrudedLonLat: Float32Array | null = null;
  let reusableCountryUnprojected: Float32Array | null = null;

  let cachedConesKey = "";
  let cachedConesEcef: {
    coneFinalEcef: Float32Array;
    coneUvs: Float32Array;
    coneModeIndexByRay: Uint8Array;
    stitchedPositionsEcef?: Float32Array;
    stitchedUvs?: Float32Array;
    stitchedModeIndexByVertex?: Uint8Array;
    stitchedIndexBuffer?: Uint32Array;
  } | null = null;
  let reusableConeUnprojected: Float32Array | null = null;
  let reusableConeUvs: Float32Array | null = null;
  let reusableConeColors: Float32Array | null = null;

  let cachedCurvesKey = "";
  let cachedCurvesEcef: {
    activeCurveCount: number;
    pointsPerCurve: number;
    curveCenterlineEcef: Float32Array;
    curveIndexBuffer: Uint32Array;
    curveModeDenseIndexes: Uint32Array;
  } | null = null;
  let reusableCurveUnprojected: Float32Array | null = null;
  let reusableCurveColors: Float32Array | null = null;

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
    colors: Float32Array;
    saddleMask?: Float32Array;
    gpuProjected?: boolean;
  } | null = null;
  let cachedCorridorsProjected: {
    vertices: Float32Array;
    indices: Uint32Array;
    uvs?: Float32Array;
    colors?: Float32Array;
    gpuProjected?: boolean;
  } | null = null;
  let cachedCurvesProjected: {
    vertices: Float32Array;
    indices: Uint32Array;
    colors: Float32Array;
    drawIndexCount?: number;
    gpuProjected?: boolean;
    isLineList?: boolean;
  } | null = null;
  let cachedCitiesProjected: {
    vertices: Float32Array;
    indices: Uint32Array;
    entityCount: number;
    gpuProjected: boolean;
  } | null = null;

  let labelCanvas: HTMLCanvasElement | null = null;
  let labelCtx: CanvasRenderingContext2D | null = null;
  let tmpThreeVec: THREE.Vector3 | null = null;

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

  let crossSectionCityA: number | null = null;
  let crossSectionCityB: number | null = null;

  function projectCityToScreen(
    c: number,
    width: number,
    height: number,
    projection: {
      start: ProjectionKind;
      end: ProjectionKind;
      percent: number;
    },
  ): { x: number; y: number } | null {
    if (!cache) return null;
    const { cityNedToEcef } = cache;
    const ex = cityNedToEcef[c * 16 + 12];
    const ey = cityNedToEcef[c * 16 + 13];
    const ez = cityNedToEcef[c * 16 + 14];
    const [px, py, pz] = blendEcefPoint(
      ex,
      ey,
      ez,
      projection,
      EARTH_RADIUS_METERS,
    );
    const sx = px;
    const sy = pz;
    const sz = -py;

    if (activeKind === "three" && threeCamera && threeNs) {
      if (!tmpThreeVec) tmpThreeVec = new threeNs.Vector3();
      tmpThreeVec.set(sx, sy, sz).project(threeCamera);
      if (tmpThreeVec.z < -1 || tmpThreeVec.z > 1) return null;
      return {
        x: (tmpThreeVec.x * 0.5 + 0.5) * width,
        y: (-tmpThreeVec.y * 0.5 + 0.5) * height,
      };
    }
    if (
      activeKind === "babylon" &&
      babylonScene &&
      babylonCamera &&
      babylonVector3 &&
      babylonMatrix
    ) {
      const proj = babylonVector3.Project(
        new babylonVector3(sx, sy, sz),
        babylonMatrix.Identity(),
        babylonScene.getTransformMatrix(),
        babylonCamera.viewport.toGlobal(width, height),
      );
      if (proj.z < 0 || proj.z > 1) return null;
      return { x: proj.x, y: proj.y };
    }
    return null;
  }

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
    const { width, height } = syncCanvasSize();
    if (labelCanvas.width !== width || labelCanvas.height !== height) {
      labelCanvas.width = width;
      labelCanvas.height = height;
    }
    ctx.clearRect(0, 0, width, height);

    const projection = {
      start: lastControls.projectionStart,
      end: lastControls.projectionEnd,
      percent: lastControls.projectionPercent,
    };
    const { cityCount, prepared } = cache;

    if (lastControls.visibility.labels) {
      const maxLabels = 90;
      const step = Math.max(1, Math.floor(cityCount / maxLabels));
      const placed: [number, number][] = [];

      ctx.font = "11px system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#1e293b";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
      ctx.lineWidth = 3;

      for (let c = 0; c < cityCount; c += step) {
        const pt = projectCityToScreen(c, width, height, projection);
        if (!pt) continue;
        const { x: screenX, y: screenY } = pt;
        if (
          screenX < 10 ||
          screenX > width - 40 ||
          screenY < 10 ||
          screenY > height - 10
        ) {
          continue;
        }
        let overlaps = false;
        for (let p = 0; p < placed.length; p += 1) {
          if (
            Math.abs(placed[p][0] - screenX) < 56 &&
            Math.abs(placed[p][1] - screenY) < 16
          ) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;
        placed.push([screenX, screenY]);

        const name = prepared.cityNames[c] ?? `#${prepared.cityCodes[c]}`;
        ctx.strokeText(name, screenX + 6, screenY);
        ctx.fillText(name, screenX + 6, screenY);
      }
    }

    if (hasCrossPins) {
      const ptA =
        crossSectionCityA !== null
          ? projectCityToScreen(crossSectionCityA, width, height, projection)
          : null;
      const ptB =
        crossSectionCityB !== null
          ? projectCityToScreen(crossSectionCityB, width, height, projection)
          : null;
      if (ptA && ptB) {
        ctx.save();
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(ptA.x, ptA.y);
        ctx.lineTo(ptB.x, ptB.y);
        ctx.stroke();
        ctx.restore();
      }
      const drawPin = (
        pt: { x: number; y: number } | null,
        tag: string,
        color: string,
      ) => {
        if (!pt) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 10px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tag, pt.x, pt.y + 0.5);
        ctx.restore();
      };
      drawPin(ptA, "A", "#f59e0b");
      drawPin(ptB, "B", "#38bdf8");
    }
  }

  function invalidateStageCaches(): void {
    cachedKnnSectorCount = -1;
    cachedKnnSelected = null;
    reusableKnnMasked = null;
    cachedCountryExtrusion = Number.NaN;
    cachedCountryExtrudedLonLat = null;
    reusableCountryUnprojected = null;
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
    cachedCorridorsProjected = null;
    cachedCurvesProjected = null;
    cachedCitiesProjected = null;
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
    threePerspectiveCamera = null;
    threeOrthoCamera = null;
    babylonScene?.dispose();
    babylonScene = null;
    babylonEngine?.dispose();
    babylonEngine = null;
    babylonCamera = null;
  }

  function syncCameraMode(mode: CameraMode): void {
    activeCameraMode = mode;
    if (threePerspectiveCamera && threeOrthoCamera && threeControls) {
      const targetCam =
        mode === "orthographic" ? threeOrthoCamera : threePerspectiveCamera;
      if (threeCamera !== targetCam) {
        if (threeCamera) {
          targetCam.position.copy(threeCamera.position);
          targetCam.up.copy(threeCamera.up);
        }
        if (threeNs && targetCam instanceof threeNs.OrthographicCamera) {
          const { width, height } = syncCanvasSize();
          const aspect = width / Math.max(1, height);
          const dist = Math.max(
            1_000,
            targetCam.position.distanceTo(threeControls.target),
          );
          const halfH = dist * Math.tan((45 * Math.PI) / 360);
          const halfW = halfH * aspect;
          targetCam.left = -halfW;
          targetCam.right = halfW;
          targetCam.top = halfH;
          targetCam.bottom = -halfH;
          targetCam.zoom = 1;
          targetCam.updateProjectionMatrix();
        } else {
          const { width, height } = syncCanvasSize();
          threePerspectiveCamera.aspect = width / Math.max(1, height);
          threePerspectiveCamera.updateProjectionMatrix();
        }
        threeCamera = targetCam;
        threeControls.object = targetCam;
        threeControls.update();
      }
    }
    if (babylonCamera && babylonCameraConst) {
      babylonCamera.mode =
        mode === "orthographic"
          ? babylonCameraConst.ORTHOGRAPHIC_CAMERA
          : babylonCameraConst.PERSPECTIVE_CAMERA;
    }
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

  async function ensureBackend(kind: SceneRendererKind): Promise<void> {
    if (adapter && activeKind === kind) return;
    disposeBackend();
    activeKind = kind;
    const { width, height } = syncCanvasSize();
    const base = import.meta.env.BASE_URL ?? "/";
    const sceneTextures: SceneTexturesConfig = {
      worldMapUrl: `${base}assets/earthmap4k.jpg`,
      coneTextureUrl: `${base}assets/coneTexture.png`,
    };

    if (kind === "three") {
      const [THREEMod, { OrbitControls }, { createThreeSceneAdapter }] =
        await Promise.all([
          import("three"),
          import("three/examples/jsm/controls/OrbitControls.js"),
          import("../scene/three/index.js"),
        ]);
      if (activeKind !== "three") return;
      threeNs = THREEMod;
      threeRenderer = new THREEMod.WebGLRenderer({
        canvas,
        antialias: true,
        preserveDrawingBuffer: true,
      });
      threeRenderer.setSize(width, height, false);
      threeScene = new THREEMod.Scene();
      threeScene.background = new THREEMod.Color(0xffffff);
      const aspect = width / Math.max(1, height);
      threePerspectiveCamera = new THREEMod.PerspectiveCamera(
        45,
        aspect,
        100,
        1e8,
      );
      threePerspectiveCamera.position.set(0, 0, EARTH_RADIUS_METERS * 2.5);
      const initHalfH =
        EARTH_RADIUS_METERS * 2.5 * Math.tan((45 * Math.PI) / 360);
      threeOrthoCamera = new THREEMod.OrthographicCamera(
        -initHalfH * aspect,
        initHalfH * aspect,
        initHalfH,
        -initHalfH,
        -1e8,
        1e8,
      );
      threeOrthoCamera.position.set(0, 0, EARTH_RADIUS_METERS * 2.5);
      threeCamera =
        activeCameraMode === "orthographic"
          ? threeOrthoCamera
          : threePerspectiveCamera;
      threeControls = new OrbitControls(threeCamera, canvas);
      threeControls.enableDamping = true;
      adapter = createThreeSceneAdapter(threeScene);
      adapter.resetScene(sceneTextures);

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
          const nextAspect = sz.width / Math.max(1, sz.height);
          if (threeNs && threeCamera instanceof threeNs.PerspectiveCamera) {
            threeCamera.aspect = nextAspect;
          } else if (threeOrthoCamera) {
            const halfH = Math.abs(threeOrthoCamera.top) || EARTH_RADIUS_METERS;
            threeOrthoCamera.left = -halfH * nextAspect;
            threeOrthoCamera.right = halfH * nextAspect;
          }
          threeCamera.updateProjectionMatrix();
        }
        threeControls.update();
        threeRenderer.render(threeScene, threeCamera);
        drawLabelsOverlay();
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return;
    }

    const [
      { ArcRotateCamera },
      { Camera },
      { Engine: BabylonEngine },
      { Color4 },
      { Matrix, Vector3 },
      { Scene: BabylonScene },
      { createBabylonSceneAdapter },
    ] = await Promise.all([
      import("@babylonjs/core/Cameras/arcRotateCamera.js"),
      import("@babylonjs/core/Cameras/camera.js"),
      import("@babylonjs/core/Engines/engine.js"),
      import("@babylonjs/core/Maths/math.color.js"),
      import("@babylonjs/core/Maths/math.vector.js"),
      import("@babylonjs/core/scene.js"),
      import("../scene/babylon/index.js"),
    ]);
    if (activeKind !== "babylon") return;
    babylonCameraConst = Camera;
    babylonVector3 = Vector3;
    babylonMatrix = Matrix;
    babylonEngine = new BabylonEngine(canvas, true, {
      preserveDrawingBuffer: true,
    });
    babylonScene = new BabylonScene(babylonEngine);
    babylonScene.useRightHandedSystem = true;
    babylonScene.clearColor = new Color4(1, 1, 1, 1);
    babylonCamera = new ArcRotateCamera(
      "sw-camera",
      -Math.PI / 2,
      Math.PI / 3,
      EARTH_RADIUS_METERS * 2.5,
      Vector3.Zero(),
      babylonScene,
    );
    babylonCamera.mode =
      activeCameraMode === "orthographic"
        ? Camera.ORTHOGRAPHIC_CAMERA
        : Camera.PERSPECTIVE_CAMERA;
    babylonCamera.minZ = 100;
    babylonCamera.maxZ = 1e8;
    babylonCamera.lowerRadiusLimit = 1_000;
    babylonCamera.upperRadiusLimit = 5e7;
    babylonCamera.wheelDeltaPercentage = 0.05;
    babylonCamera.pinchDeltaPercentage = 0.05;
    babylonCamera.attachControl(canvas, true);
    adapter = createBabylonSceneAdapter(babylonScene);
    adapter.resetScene(sceneTextures);

    babylonEngine.runRenderLoop(() => {
      if (
        babylonCamera &&
        babylonCameraConst &&
        babylonCamera.mode === babylonCameraConst.ORTHOGRAPHIC_CAMERA
      ) {
        const { width, height } = syncCanvasSize();
        const aspect = width / Math.max(1, height);
        const halfH =
          babylonCamera.radius * Math.tan((babylonCamera.fov || 0.8) * 0.5);
        const halfW = halfH * aspect;
        babylonCamera.orthoLeft = -halfW;
        babylonCamera.orthoRight = halfW;
        babylonCamera.orthoTop = halfH;
        babylonCamera.orthoBottom = -halfH;
      }
      babylonScene?.render();
      drawLabelsOverlay();
    });
  }

  function projectEcefPointForCamera(
    x: number,
    y: number,
    z: number,
    controls: UiControlsState | null,
  ): { tx: number; ty: number; tz: number; isProjected: boolean } {
    const startMode = controls?.projectionStart ?? "globe";
    const endMode = controls?.projectionEnd ?? "globe";
    const percent = controls?.projectionPercent ?? 0;
    const zCoeff = controls?.zCoeff ?? 1;
    const isProjected =
      startMode !== "globe" || (percent > 0 && endMode !== "globe");

    if (!isProjected) {
      const sceneVec = ecefToSceneCoords(new Float32Array([x, y, z]));
      return {
        tx: sceneVec[0],
        ty: sceneVec[1],
        tz: sceneVec[2],
        isProjected: false,
      };
    }

    const r = Math.hypot(x, y, z) || EARTH_RADIUS_METERS;
    const lon = Math.atan2(y, x);
    const lat = Math.asin(Math.max(-1, Math.min(1, z / r)));
    const h = (r - EARTH_RADIUS_METERS) * zCoeff;
    const s =
      startMode === "globe"
        ? ([x, y, z] as [number, number, number])
        : projectLonLatHeight(lon, lat, h, startMode, EARTH_RADIUS_METERS);
    let px = s[0];
    let py = s[1];
    let pz = s[2];
    const t = Math.max(0, Math.min(1, percent / 100));
    if (t > 0 && startMode !== endMode) {
      const e =
        endMode === "globe"
          ? ([x, y, z] as [number, number, number])
          : projectLonLatHeight(lon, lat, h, endMode, EARTH_RADIUS_METERS);
      px = s[0] + (e[0] - s[0]) * t;
      py = s[1] + (e[1] - s[1]) * t;
      pz = s[2] + (e[2] - s[2]) * t;
    }
    return { tx: px, ty: pz, tz: -py, isProjected: true };
  }

  function framePoint(x: number, y: number, z: number, distance: number): void {
    const { tx, ty, tz, isProjected } = projectEcefPointForCamera(
      x,
      y,
      z,
      lastControls,
    );

    if (threeCamera && threeControls) {
      threeControls.target.set(tx, ty, tz);
      if (isProjected) {
        threeCamera.position.set(tx, ty + distance, tz);
      } else {
        const len = Math.hypot(tx, ty, tz) || 1;
        threeCamera.position.set(
          tx + (tx / len) * distance,
          ty + (ty / len) * distance,
          tz + (tz / len) * distance,
        );
      }
      threeControls.update();
    } else if (babylonCamera && babylonVector3) {
      babylonCamera.setTarget(new babylonVector3(tx, ty, tz));
      if (isProjected) {
        babylonCamera.alpha = -Math.PI / 2;
        babylonCamera.beta = 0.05;
      }
      babylonCamera.radius = distance;
    }
  }

  function frameDatasetCentroid(
    controls: UiControlsState | null = lastControls,
    fitDistance = true,
    preserveOrientation = false,
  ): void {
    if (!cache || cache.cityCount === 0) return;
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    const pts = new Float32Array(cache.cityCount * 3);
    let isProjected = false;
    for (let c = 0; c < cache.cityCount; c += 1) {
      const p = projectEcefPointForCamera(
        cache.cityNedToEcef[c * 16 + 12],
        cache.cityNedToEcef[c * 16 + 13],
        cache.cityNedToEcef[c * 16 + 14],
        controls,
      );
      isProjected = p.isProjected;
      pts[c * 3 + 0] = p.tx;
      pts[c * 3 + 1] = p.ty;
      pts[c * 3 + 2] = p.tz;
      sumX += p.tx;
      sumY += p.ty;
      sumZ += p.tz;
    }
    const cx = sumX / cache.cityCount;
    const cy = sumY / cache.cityCount;
    const cz = sumZ / cache.cityCount;

    let maxR = 0;
    for (let c = 0; c < cache.cityCount; c += 1) {
      const r = Math.hypot(
        pts[c * 3 + 0] - cx,
        pts[c * 3 + 1] - cy,
        pts[c * 3 + 2] - cz,
      );
      if (r > maxR) maxR = r;
    }
    const conePad = Math.min(
      EARTH_RADIUS_METERS * 0.35,
      cache.knnBase.coneLengthMeters * 0.5,
    );
    const boundingRadius = Math.max(250_000, maxR + conePad);
    const halfFov = (45 * Math.PI) / 360;
    const dist = (boundingRadius / Math.sin(halfFov)) * 1.15;

    if (threeCamera && threeControls) {
      if (preserveOrientation) {
        const deltaX = cx - threeControls.target.x;
        const deltaY = cy - threeControls.target.y;
        const deltaZ = cz - threeControls.target.z;
        threeControls.target.set(cx, cy, cz);
        threeCamera.position.set(
          threeCamera.position.x + deltaX,
          threeCamera.position.y + deltaY,
          threeCamera.position.z + deltaZ,
        );
      } else {
        threeControls.target.set(cx, cy, cz);
        if (fitDistance) {
          if (isProjected) {
            threeCamera.position.set(cx, cy + dist, cz);
          } else {
            const len = Math.hypot(cx, cy, cz) || 1;
            threeCamera.position.set(
              cx + (cx / len) * dist,
              cy + (cy / len) * dist,
              cz + (cz / len) * dist,
            );
          }
          if (threeNs && threeCamera instanceof threeNs.OrthographicCamera) {
            const { width, height } = syncCanvasSize();
            const aspect = width / Math.max(1, height);
            const halfH = dist * Math.tan(halfFov);
            const halfW = halfH * aspect;
            threeCamera.left = -halfW;
            threeCamera.right = halfW;
            threeCamera.top = halfH;
            threeCamera.bottom = -halfH;
            threeCamera.zoom = 1;
            threeCamera.updateProjectionMatrix();
          }
        }
      }
      threeControls.update();
    } else if (babylonCamera && babylonVector3) {
      babylonCamera.setTarget(new babylonVector3(cx, cy, cz));
      if (fitDistance && !preserveOrientation) {
        if (isProjected) {
          babylonCamera.alpha = -Math.PI / 2;
          babylonCamera.beta = 0.05;
        }
        babylonCamera.radius = dist;
      }
    }
  }

  function packUnprojectedCountries(
    vertexCount: number,
    countryExtrudedLonLat: Float32Array,
  ): Float32Array {
    const needed = vertexCount * 3;
    if (
      !reusableCountryUnprojected ||
      reusableCountryUnprojected.length !== needed
    ) {
      reusableCountryUnprojected = new Float32Array(needed);
    }
    const out = reusableCountryUnprojected;
    for (let i = 0; i < vertexCount; i += 1) {
      out[i * 3 + 0] = countryExtrudedLonLat[i * 4 + 0];
      out[i * 3 + 1] = countryExtrudedLonLat[i * 4 + 1];
      out[i * 3 + 2] = countryExtrudedLonLat[i * 4 + 2];
    }
    return out;
  }

  function packUnprojectedCones(
    cityCount: number,
    facetCount: number,
    cityNedToEcef: Float64Array,
    coneFinalEcef: Float32Array,
  ): Float32Array {
    const vertsPerCity = facetCount + 1;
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
      for (let a = 0; a < facetCount; a += 1) {
        const src = (c * facetCount + a) * 4;
        const dst = (baseV + 1 + a) * 3;
        out[dst + 0] = coneFinalEcef[src + 0];
        out[dst + 1] = coneFinalEcef[src + 1];
        out[dst + 2] = coneFinalEcef[src + 2];
      }
    }
    return out;
  }

  function packUnprojectedConeUvs(
    cityCount: number,
    facetCount: number,
    cityNedToEcef: Float64Array,
    coneUvs: Float32Array,
  ): Float32Array {
    const vertsPerCity = facetCount + 1;
    const needed = cityCount * vertsPerCity * 2;
    if (!reusableConeUvs || reusableConeUvs.length !== needed) {
      reusableConeUvs = new Float32Array(needed);
    }
    const out = reusableConeUvs;
    const twoPi = Math.PI * 2;
    for (let c = 0; c < cityCount; c += 1) {
      const baseV = c * vertsPerCity;
      const sx = cityNedToEcef[c * 16 + 12];
      const sy = cityNedToEcef[c * 16 + 13];
      const sz = cityNedToEcef[c * 16 + 14];
      const sLen = Math.hypot(sx, sy, sz) || 1;
      const lon = Math.atan2(sy, sx);
      const lat = Math.asin(Math.max(-1, Math.min(1, sz / sLen)));
      out[baseV * 2 + 0] = 0.5 + lon / twoPi;
      out[baseV * 2 + 1] = 0.5 - lat / Math.PI;
      for (let a = 0; a < facetCount; a += 1) {
        const src = (c * facetCount + a) * 2;
        const dst = (baseV + 1 + a) * 2;
        out[dst + 0] = coneUvs[src + 0];
        out[dst + 1] = coneUvs[src + 1];
      }
    }
    return out;
  }

  function hexToRgb(hex: string): [number, number, number] {
    const clean = hex.replace("#", "");
    const num = Number.parseInt(clean, 16);
    if (!Number.isFinite(num)) return [0.92, 0.87, 0.87];
    return [
      ((num >> 16) & 0xff) / 255,
      ((num >> 8) & 0xff) / 255,
      (num & 0xff) / 255,
    ];
  }

  function resolveModeCurveShape(
    prepared: PreparedDataset,
    modeDenseIndex: number,
    controls: UiControlsState,
  ): "smooth" | "broken" | "ignore" {
    const mIdx =
      modeDenseIndex === 255 ? prepared.roadDenseIndex : modeDenseIndex;
    const code = prepared.modeCodes[mIdx] ?? 7;
    return controls.modeCurveShapes[code] ?? controls.curveShape;
  }

  function ensureExcludedSpeedTable(
    modeCurveShapes?: Readonly<Record<number, ModeCurveShape>>,
  ): void {
    if (!cache) return;
    const { prepared, speedInput, atlas, baseControls } = cache;
    const excluded: number[] = [];
    if (modeCurveShapes) {
      for (let m = 0; m < prepared.modeCodes.length; m += 1) {
        if (
          m !== prepared.roadDenseIndex &&
          modeCurveShapes[prepared.modeCodes[m]] === "ignore"
        ) {
          excluded.push(m);
        }
      }
    }
    const nextKey = excluded.join(",");
    if (nextKey === cache.excludedModesKey) return;
    cache.excludedModesKey = nextKey;
    cache.speedTable = computeSpeedAlphaTable({
      firstYear: prepared.yearSpan.firstYear,
      lastYear: prepared.yearSpan.lastYear,
      roadModeDenseIndex: prepared.roadDenseIndex,
      modes: speedInput.modes,
      speedSeries: speedInput.speedSeries,
      activeYearsByMode: speedInput.activeYearsByMode,
      excludedModeDenseIndexes: excluded,
    });
    cache.curveHeights = computeCurveHeightPrecompute({
      curveEdgeCount: atlas.curveEdgeCount,
      curveYearBegin: atlas.curveYearBegin,
      curveYearEnd: atlas.curveYearEnd,
      curveModeDenseIndexes: atlas.curveModeDenseIndexes,
      curveThetaRadians: atlas.curveThetaRadians,
      curveBaseControls: baseControls.curveBaseControls,
      annualGlobals: cache.speedTable.annualGlobals,
      modeSpeedMps: cache.speedTable.modeSpeedMps,
      modeCount: cache.speedTable.modeCount,
      firstYear: prepared.yearSpan.firstYear,
      lastYear: prepared.yearSpan.lastYear,
    });
    cachedConesKey = "";
    cachedCurvesKey = "";
  }

  function filterAerialCurves(
    aerialCenterlines: Float32Array,
    curveHeightByEdgeYear: Float32Array,
    yearCount: number,
    yearIndex: number,
    maxCurves: number,
    pointsPerCurve: number,
    curveModeDenseIndexes: Uint32Array,
    prepared: PreparedDataset,
    controls: UiControlsState,
  ): { count: number; centerlines: Float32Array; colors: Float32Array } {
    const activeEdges: { ai: number; mIdx: number; broken: boolean }[] = [];
    let ai = 0;
    for (let e = 0; e < maxCurves; e += 1) {
      const h = curveHeightByEdgeYear[e * yearCount + yearIndex];
      if (h === undefined || h < 0) continue;
      const mIdx = curveModeDenseIndexes[e] ?? 0;
      const shape = resolveModeCurveShape(prepared, mIdx, controls);
      if (shape !== "ignore") {
        activeEdges.push({ ai, mIdx, broken: shape === "broken" });
      }
      ai += 1;
    }
    const count = activeEdges.length;
    const centerlines = new Float32Array(count * pointsPerCurve * 4);
    const colors = new Float32Array(count * pointsPerCurve * 3);
    const midIdx = Math.floor((pointsPerCurve - 1) / 2);
    const denom = Math.max(1, pointsPerCurve - 1);

    for (let outI = 0; outI < count; outI += 1) {
      const { ai: srcI, mIdx, broken } = activeEdges[outI];
      const srcBase = srcI * pointsPerCurve;
      const dstBase = outI * pointsPerCurve;
      const rgb = resolveModeRgb(prepared, mIdx, controls);
      if (broken && pointsPerCurve > 3) {
        const ax = aerialCenterlines[srcBase * 4 + 0];
        const ay = aerialCenterlines[srcBase * 4 + 1];
        const az = aerialCenterlines[srcBase * 4 + 2];
        const mx = aerialCenterlines[(srcBase + midIdx) * 4 + 0];
        const my = aerialCenterlines[(srcBase + midIdx) * 4 + 1];
        const mz = aerialCenterlines[(srcBase + midIdx) * 4 + 2];
        const bx = aerialCenterlines[(srcBase + pointsPerCurve - 1) * 4 + 0];
        const by = aerialCenterlines[(srcBase + pointsPerCurve - 1) * 4 + 1];
        const bz = aerialCenterlines[(srcBase + pointsPerCurve - 1) * 4 + 2];
        for (let s = 0; s < pointsPerCurve; s += 1) {
          const t = s / denom;
          const out4 = (dstBase + s) * 4;
          if (t <= 0.5) {
            const u = t * 2;
            centerlines[out4 + 0] = ax + (mx - ax) * u;
            centerlines[out4 + 1] = ay + (my - ay) * u;
            centerlines[out4 + 2] = az + (mz - az) * u;
          } else {
            const u = (t - 0.5) * 2;
            centerlines[out4 + 0] = mx + (bx - mx) * u;
            centerlines[out4 + 1] = my + (by - my) * u;
            centerlines[out4 + 2] = mz + (bz - mz) * u;
          }
          centerlines[out4 + 3] = 1;
        }
      } else {
        centerlines.set(
          aerialCenterlines.subarray(
            srcBase * 4,
            (srcBase + pointsPerCurve) * 4,
          ),
          dstBase * 4,
        );
      }
      for (let s = 0; s < pointsPerCurve; s += 1) {
        const out3 = (dstBase + s) * 3;
        colors[out3 + 0] = rgb[0];
        colors[out3 + 1] = rgb[1];
        colors[out3 + 2] = rgb[2];
      }
    }
    return { count, centerlines, colors };
  }

  function resolveModeRgb(
    prepared: PreparedDataset,
    modeDenseIndex: number,
    controls: UiControlsState,
  ): [number, number, number] {
    const mIdx =
      modeDenseIndex === 255 ? prepared.roadDenseIndex : modeDenseIndex;
    const code = prepared.modeCodes[mIdx] ?? 7;
    const terrestrial = prepared.modeTerrestrialFlags[mIdx] === 1;
    const isRoad = mIdx === prepared.roadDenseIndex;
    const hex =
      controls.modeColors[code] ??
      (isRoad
        ? controls.coneColor
        : getDefaultModeColor(code, terrestrial, isRoad));
    return hexToRgb(hex);
  }

  function packStitchedConeColors(
    modeIndexByVertex: Uint8Array,
    prepared: PreparedDataset,
    controls: UiControlsState,
  ): Float32Array {
    const vCount = modeIndexByVertex.length;
    const out = new Float32Array(vCount * 3);
    for (let v = 0; v < vCount; v += 1) {
      const rgb = resolveModeRgb(
        prepared,
        modeIndexByVertex[v] ?? 255,
        controls,
      );
      out[v * 3 + 0] = rgb[0];
      out[v * 3 + 1] = rgb[1];
      out[v * 3 + 2] = rgb[2];
    }
    return out;
  }

  function appendEndpointSpheres(
    tubeVerts: Float32Array,
    tubeColors: Float32Array,
    tubeIndices: Uint32Array,
    tubeIndexCount: number,
    centerlines: Float32Array,
    pointColors: Float32Array,
    activeCount: number,
    pointsPerCurve: number,
    radialSegments: number,
    radiusMeters: number,
  ): {
    vertices: Float32Array;
    colors: Float32Array;
    indices: Uint32Array;
    drawIndexCount: number;
  } {
    if (activeCount === 0) {
      return {
        vertices: tubeVerts,
        colors: tubeColors,
        indices: tubeIndices,
        drawIndexCount: tubeIndexCount,
      };
    }
    const slices = Math.max(6, radialSegments);
    const stacks = Math.max(4, Math.round(slices / 2));
    const vertsPerSphere = (stacks + 1) * (slices + 1);
    const trisPerSphere = stacks * slices * 2;

    const seen = new Set<string>();
    const endpoints: {
      x: number;
      y: number;
      z: number;
      r: number;
      g: number;
      b: number;
    }[] = [];
    for (let c = 0; c < activeCount; c += 1) {
      const pStart = c * pointsPerCurve;
      const pEnd = pStart + pointsPerCurve - 1;
      for (const idx of [pStart, pEnd]) {
        const x = centerlines[idx * 4 + 0];
        const y = centerlines[idx * 4 + 1];
        const z = centerlines[idx * 4 + 2];
        const key = `${Math.round(x)}:${Math.round(y)}:${Math.round(z)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        endpoints.push({
          x,
          y,
          z,
          r: pointColors[idx * 3 + 0],
          g: pointColors[idx * 3 + 1],
          b: pointColors[idx * 3 + 2],
        });
      }
    }

    const baseVertOffset = tubeVerts.length / 3;
    const totalVerts = baseVertOffset + endpoints.length * vertsPerSphere;
    const outVerts = new Float32Array(totalVerts * 3);
    const outColors = new Float32Array(totalVerts * 3);
    outVerts.set(tubeVerts, 0);
    outColors.set(tubeColors, 0);

    const sphereIndexCount = endpoints.length * trisPerSphere * 3;
    const outIndices = new Uint32Array(tubeIndexCount + sphereIndexCount);
    outIndices.set(tubeIndices.subarray(0, tubeIndexCount), 0);

    let vCursor = baseVertOffset;
    let iCursor = tubeIndexCount;
    for (const ep of endpoints) {
      const sphereBase = vCursor;
      for (let st = 0; st <= stacks; st += 1) {
        const phi = (st / stacks) * Math.PI;
        const sinPhi = Math.sin(phi);
        const cosPhi = Math.cos(phi);
        for (let sl = 0; sl <= slices; sl += 1) {
          const theta = (sl / slices) * Math.PI * 2;
          const nx = sinPhi * Math.cos(theta);
          const ny = cosPhi;
          const nz = sinPhi * Math.sin(theta);
          outVerts[vCursor * 3 + 0] = ep.x + nx * radiusMeters;
          outVerts[vCursor * 3 + 1] = ep.y + ny * radiusMeters;
          outVerts[vCursor * 3 + 2] = ep.z + nz * radiusMeters;
          outColors[vCursor * 3 + 0] = ep.r;
          outColors[vCursor * 3 + 1] = ep.g;
          outColors[vCursor * 3 + 2] = ep.b;
          vCursor += 1;
        }
      }
      for (let st = 0; st < stacks; st += 1) {
        for (let sl = 0; sl < slices; sl += 1) {
          const a = sphereBase + st * (slices + 1) + sl;
          const b = a + slices + 1;
          outIndices[iCursor++] = a;
          outIndices[iCursor++] = b;
          outIndices[iCursor++] = a + 1;
          outIndices[iCursor++] = b;
          outIndices[iCursor++] = b + 1;
          outIndices[iCursor++] = a + 1;
        }
      }
    }

    return {
      vertices: outVerts,
      colors: outColors,
      indices: outIndices,
      drawIndexCount: iCursor,
    };
  }

  function packConeColors(
    cityCount: number,
    facetCount: number,
    coneModeIndexByRay: Uint8Array,
    prepared: PreparedDataset,
    controls: UiControlsState,
  ): Float32Array {
    const vertsPerCity = facetCount + 1;
    const needed = cityCount * vertsPerCity * 3;
    if (!reusableConeColors || reusableConeColors.length !== needed) {
      reusableConeColors = new Float32Array(needed);
    }
    const out = reusableConeColors;
    const roadRgb = resolveModeRgb(prepared, prepared.roadDenseIndex, controls);
    for (let c = 0; c < cityCount; c += 1) {
      const baseV = c * vertsPerCity;
      out[baseV * 3 + 0] = roadRgb[0];
      out[baseV * 3 + 1] = roadRgb[1];
      out[baseV * 3 + 2] = roadRgb[2];
      for (let a = 0; a < facetCount; a += 1) {
        const mIdx = coneModeIndexByRay[c * facetCount + a] ?? 255;
        const rgb = resolveModeRgb(prepared, mIdx, controls);
        const dst = (baseV + 1 + a) * 3;
        out[dst + 0] = rgb[0];
        out[dst + 1] = rgb[1];
        out[dst + 2] = rgb[2];
      }
    }
    return out;
  }

  function packTubeFromCenterlines(
    centerlines: Float32Array,
    pointColors: Float32Array,
    activeCount: number,
    pointsPerCurve: number,
    radialSegments: number,
    radiusMeters: number,
  ): { vertices: Float32Array; colors: Float32Array } {
    const rad = Math.max(3, radialSegments);
    const outVerts = new Float32Array(activeCount * pointsPerCurve * rad * 3);
    const outColors = new Float32Array(activeCount * pointsPerCurve * rad * 3);
    for (let c = 0; c < activeCount; c += 1) {
      const pBase = c * pointsPerCurve;
      for (let s = 0; s < pointsPerCurve; s += 1) {
        const cur = (pBase + s) * 4;
        const px = centerlines[cur + 0];
        const py = centerlines[cur + 1];
        const pz = centerlines[cur + 2];

        const prevIdx = s > 0 ? pBase + s - 1 : pBase + s;
        const nextIdx = s < pointsPerCurve - 1 ? pBase + s + 1 : pBase + s;
        let tx = centerlines[nextIdx * 4 + 0] - centerlines[prevIdx * 4 + 0];
        let ty = centerlines[nextIdx * 4 + 1] - centerlines[prevIdx * 4 + 1];
        let tz = centerlines[nextIdx * 4 + 2] - centerlines[prevIdx * 4 + 2];
        const tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;

        // Orthonormal basis (side, binormal) perpendicular to tangent T
        let sx = ty * pz - tz * py;
        let sy = tz * px - tx * pz;
        let sz = tx * py - ty * px;
        let sLen = Math.hypot(sx, sy, sz);
        if (sLen < 1e-6) {
          const ax = Math.abs(tx) < 0.9 ? 1 : 0;
          const ay = Math.abs(tx) < 0.9 ? 0 : 1;
          sx = -tz * ay;
          sy = tz * ax;
          sz = tx * ay - ty * ax;
          sLen = Math.hypot(sx, sy, sz) || 1;
        }
        sx /= sLen;
        sy /= sLen;
        sz /= sLen;

        const bx = ty * sz - tz * sy;
        const by = tz * sx - tx * sz;
        const bz = tx * sy - ty * sx;

        const cSrc = (pBase + s) * 3;
        const cr = pointColors[cSrc + 0];
        const cg = pointColors[cSrc + 1];
        const cb = pointColors[cSrc + 2];

        const ringBase = (pBase + s) * rad;
        for (let r = 0; r < rad; r += 1) {
          const phi = (r * Math.PI * 2) / rad;
          const cPhi = Math.cos(phi) * radiusMeters;
          const sPhi = Math.sin(phi) * radiusMeters;
          const dst = (ringBase + r) * 3;
          outVerts[dst + 0] = px + sx * cPhi + bx * sPhi;
          outVerts[dst + 1] = py + sy * cPhi + by * sPhi;
          outVerts[dst + 2] = pz + sz * cPhi + bz * sPhi;
          outColors[dst + 0] = cr;
          outColors[dst + 1] = cg;
          outColors[dst + 2] = cb;
        }
      }
    }
    return { vertices: outVerts, colors: outColors };
  }

  function packTerrestrialArcColors(
    count: number,
    pointsPerCurve: number,
    modeDenseIndexes: Uint32Array,
    prepared: PreparedDataset,
    controls: UiControlsState,
  ): Float32Array {
    const colors = new Float32Array(count * pointsPerCurve * 3);
    for (let i = 0; i < count; i += 1) {
      const rgb = resolveModeRgb(prepared, modeDenseIndexes[i], controls);
      for (let s = 0; s < pointsPerCurve; s += 1) {
        const cBase = (i * pointsPerCurve + s) * 3;
        colors[cBase + 0] = rgb[0];
        colors[cBase + 1] = rgb[1];
        colors[cBase + 2] = rgb[2];
      }
    }
    return colors;
  }

  function packUnprojectedCurves(
    maxCurves: number,
    activeCurveCount: number,
    pointsPerCurve: number,
    curveCenterlineEcef: Float32Array,
  ): Float32Array {
    const needed = maxCurves * pointsPerCurve * 3;
    if (
      !reusableCurveUnprojected ||
      reusableCurveUnprojected.length !== needed
    ) {
      reusableCurveUnprojected = new Float32Array(needed);
    }
    const out = reusableCurveUnprojected;
    const count = activeCurveCount * pointsPerCurve;
    for (let i = 0; i < count; i += 1) {
      out[i * 3 + 0] = curveCenterlineEcef[i * 4 + 0];
      out[i * 3 + 1] = curveCenterlineEcef[i * 4 + 1];
      out[i * 3 + 2] = curveCenterlineEcef[i * 4 + 2];
    }
    return out;
  }

  async function applyControlsNow(controls: UiControlsState): Promise<void> {
    await rendererReady;
    if (!cache || !adapter) return;
    ensureExcludedSpeedTable(controls.modeCurveShapes);
    const {
      prepared,
      cityCount,
      cityNedToEcef,
      knnBase,
      speedTable,
      atlas,
      baseControls,
      curveHeights,
      tPaysInf,
      countryMesh,
    } = cache;

    const projection = {
      start: controls.projectionStart,
      end: controls.projectionEnd,
      percent: controls.projectionPercent,
    };
    const projKey = `${controls.projectionStart}:${controls.projectionEnd}:${controls.projectionPercent}:${controls.zCoeff}`;
    const projDirty = projKey !== lastProjectionKey;
    const visKey = `${controls.visibility.countries}:${controls.visibility.cones}:${controls.visibility.curves}:${controls.visibility.cities}:${controls.visibility.labels}`;
    const visDirty = visKey !== lastVisibilityKey;
    const yearFloat = Math.max(
      0,
      Math.min(
        prepared.yearSpan.yearCount - 1,
        controls.year - prepared.yearSpan.firstYear,
      ),
    );
    const yearIndex = Math.floor(yearFloat);
    const yearNext = Math.min(prepared.yearSpan.yearCount - 1, yearIndex + 1);
    const yearFrac = yearFloat - yearIndex;
    const activeAnnualGlobals =
      yearFrac > 1e-4 && yearNext > yearIndex
        ? (() => {
            const out = new Float32Array(speedTable.annualGlobals);
            const b0 = yearIndex * 4;
            const b1 = yearNext * 4;
            for (let k = 0; k < 4; k += 1) {
              out[b0 + k] =
                speedTable.annualGlobals[b0 + k] * (1 - yearFrac) +
                speedTable.annualGlobals[b1 + k] * yearFrac;
            }
            return out;
          })()
        : speedTable.annualGlobals;
    const activeModeAlpha =
      yearFrac > 1e-4 && yearNext > yearIndex
        ? (() => {
            const out = new Float32Array(speedTable.modeAlpha);
            const r0 = yearIndex * speedTable.modeCount;
            const r1 = yearNext * speedTable.modeCount;
            for (let m = 0; m < speedTable.modeCount; m += 1) {
              const a0 = speedTable.modeAlpha[r0 + m];
              const a1 = speedTable.modeAlpha[r1 + m];
              out[r0 + m] =
                a0 >= 0 && a1 >= 0 ? a0 * (1 - yearFrac) + a1 * yearFrac : a0;
            }
            return out;
          })()
        : speedTable.modeAlpha;
    const activeModeSpeedMps =
      yearFrac > 1e-4 && yearNext > yearIndex
        ? (() => {
            const out = new Float32Array(speedTable.modeSpeedMps);
            const r0 = yearIndex * speedTable.modeCount;
            const r1 = yearNext * speedTable.modeCount;
            for (let m = 0; m < speedTable.modeCount; m += 1) {
              const s0 = speedTable.modeSpeedMps[r0 + m];
              const s1 = speedTable.modeSpeedMps[r1 + m];
              out[r0 + m] =
                s0 >= 0 && s1 >= 0 ? s0 * (1 - yearFrac) + s1 * yearFrac : s0;
            }
            return out;
          })()
        : speedTable.modeSpeedMps;

    const extDirty = controls.countryExtrusion !== cachedCountryExtrusion;
    const modeColorKey = JSON.stringify(controls.modeColors);
    const modeElevKey = JSON.stringify(controls.modeArcElevations);
    const variantKey = JSON.stringify(controls.activeVariants);
    const facetCount = controls.coneFacetCount;
    const coneSlopeMode =
      controls.coneShapeMode === "fastest-terrestrial"
        ? "fastest-terrestrial"
        : "road-only";
    const conesKey = `${yearFloat.toFixed(2)}:${controls.coneSectorCount}:${facetCount}:${controls.kSelectedNeighbor}:${controls.coneRestrictionMode}:${coneSlopeMode}:${controls.coneColor}:${controls.anamorphosisPercent}:${variantKey}:${activeProfile}:${modeColorKey}`;
    const conesDirty = conesKey !== cachedConesKey;
    const modeShapeKey = JSON.stringify(controls.modeCurveShapes);
    const curvePoints =
      controls.curveShape === "broken" ? 3 : controls.curvePointsPerCurve;
    const curvesKey = `${yearFloat.toFixed(2)}:${controls.curveShape}:${modeShapeKey}:${modeElevKey}:${curvePoints}:${controls.showTerrestrialArcs}:${controls.arcThickness}:${controls.coneShapeMode}:${controls.corridorProfileMode}:${controls.saddleWidthKm}:${controls.useSaddleTexture}:${controls.saddleColor}:${controls.anamorphosisPercent}:${variantKey}:${facetCount}:${modeColorKey}`;
    const curvesDirty = curvesKey !== cachedCurvesKey;

    syncCameraMode(controls.cameraMode);

    if (
      projDirty &&
      !visDirty &&
      !extDirty &&
      !conesDirty &&
      !curvesDirty &&
      (!controls.visibility.countries || cachedCountriesProjected !== null) &&
      (!controls.visibility.cones || cachedConesProjected !== null) &&
      (!controls.visibility.curves || cachedCurvesProjected !== null) &&
      (!controls.visibility.cities || cachedCitiesProjected !== null)
    ) {
      lastProjectionKey = projKey;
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
      frameDatasetCentroid(controls, controls.autoFitScreen, true);
      return;
    }

    if (controls.visibility.countries && countryMesh) {
      if (extDirty || !cachedCountryExtrudedLonLat) {
        const ext = computeCountryExtrusion({
          vertexCount: countryMesh.vertexCount,
          countryInputVertices: countryMesh.countryInputVertices,
          extrusion: -(controls.countryExtrusion / 100) * EARTH_RADIUS_METERS,
        });
        cachedCountryExtrudedLonLat = ext.countryExtrudedLonLat;
        cachedCountryExtrusion = controls.countryExtrusion;
      }
      if (extDirty || !cachedCountriesProjected) {
        cachedCountriesProjected = {
          vertices: packUnprojectedCountries(
            countryMesh.vertexCount,
            cachedCountryExtrudedLonLat,
          ),
          indices: countryMesh.indices,
          uvs: countryMesh.uvs,
          gpuProjected: true,
          isLonLat: true,
        };
      }
    }

    let activeCityMatrices: Float64Array | Float32Array = cityNedToEcef;
    let anamorphRes: ReturnType<typeof computeTimeSpaceAnamorphosis> | null =
      null;
    if (controls.anamorphosisPercent > 0 && cityCount > 0) {
      const gBase = yearIndex * 4;
      const anamorphInput = {
        cityCount,
        cityNedToEcef,
        edgeOriginIndexes: atlas.terrestrialOriginIndexes,
        edgeDestIndexes: atlas.terrestrialDestIndexes,
        edgeModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
        edgeYearBegins: atlas.terrestrialYearBegin,
        edgeYearEnds: atlas.terrestrialYearEnd,
        modeTerrestrialFlags: prepared.modeTerrestrialFlags,
        modeAlpha: activeModeAlpha,
        modeSpeedMps: activeModeSpeedMps,
        vMaxMps: activeAnnualGlobals[gBase + 0] ?? 1,
        roadAlpha: activeAnnualGlobals[gBase + 2] ?? 0,
        modeCount: speedTable.modeCount,
        year: Math.floor(controls.year),
        yearIndex,
        anamorphosisPercent: controls.anamorphosisPercent,
      };
      anamorphRes =
        controls.activeVariants.anamorphosis ===
        "time-space-anamorphosis-azimuthal"
          ? computeAzimuthalTimeSpaceAnamorphosis({
              ...anamorphInput,
              centerCityIndex: 0,
            })
          : computeTimeSpaceAnamorphosis(anamorphInput);
      activeCityMatrices = anamorphRes.deformedCityNedToEcef;
    }

    if (controls.visibility.cones && cityCount > 0) {
      if (facetCount !== cachedConeFacetCount || !cachedConeTopo) {
        cachedConeTopo = buildConeTopology({
          cityCount,
          azimuthSampleCount: facetCount,
        });
        cachedConeFacetCount = facetCount;
      }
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
        const effectiveConeLengthMeters =
          controls.coneRestrictionMode === "raw"
            ? knnBase.coneLengthMeters
            : Math.max(knnBase.coneLengthMeters, EARTH_RADIUS_METERS * 2);
        const raw = computeRawCones({
          cityCount,
          cityNedToEcef: activeCityMatrices,
          annualGlobals: activeAnnualGlobals,
          modeAlpha: activeModeAlpha,
          modeCount: speedTable.modeCount,
          yearIndex,
          year: Math.floor(controls.year),
          edgeRangesByCity: atlas.edgeRangesByCity,
          terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
          terrestrialYearBegin: atlas.terrestrialYearBegin,
          terrestrialYearEnd: atlas.terrestrialYearEnd,
          terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
          coneLengthMeters: effectiveConeLengthMeters,
          attenuationRadians: Math.PI / 9,
          azimuthSampleCount: facetCount,
          coneShapeMode: coneSlopeMode,
        });
        if (
          anamorphRes &&
          anamorphRes.movedCityCount > 0 &&
          anamorphRes.cityEffectiveAlphaByAzimuth
        ) {
          for (let c = 0; c < cityCount; c += 1) {
            if (anamorphRes.pinnedMask[c] === 1) continue;
            const mBase = c * 16;
            const sx = activeCityMatrices[mBase + 12];
            const sy = activeCityMatrices[mBase + 13];
            const sz = activeCityMatrices[mBase + 14];
            for (let i = 0; i < facetCount; i += 1) {
              const theta = (Math.PI * 2 * i) / facetCount;
              const alpha = anamorphRes.cityEffectiveAlphaByAzimuth(c, theta);
              const ray = c * facetCount + i;
              raw.coneAlphaByRay[ray] = alpha;
              const cosA = Math.cos(alpha);
              const sinA = Math.sin(alpha);
              const vx = effectiveConeLengthMeters * cosA * Math.cos(theta);
              const vy = effectiveConeLengthMeters * cosA * Math.sin(theta);
              const vz = effectiveConeLengthMeters * sinA;
              raw.rawConeRimEcef[ray * 4 + 0] =
                activeCityMatrices[mBase + 0] * vx +
                activeCityMatrices[mBase + 4] * vy +
                activeCityMatrices[mBase + 8] * vz +
                sx;
              raw.rawConeRimEcef[ray * 4 + 1] =
                activeCityMatrices[mBase + 1] * vx +
                activeCityMatrices[mBase + 5] * vy +
                activeCityMatrices[mBase + 9] * vz +
                sy;
              raw.rawConeRimEcef[ray * 4 + 2] =
                activeCityMatrices[mBase + 2] * vx +
                activeCityMatrices[mBase + 6] * vy +
                activeCityMatrices[mBase + 10] * vz +
                sz;
            }
          }
        }
        const needsConeIntersection =
          controls.coneRestrictionMode === "cones-only" ||
          controls.coneRestrictionMode === "countries-and-cones";
        let tConesMeters: Float32Array | undefined;
        if (needsConeIntersection) {
          const limit = knnBase.neighborLimit;
          const kMax = Math.max(0, Math.min(limit, controls.kSelectedNeighbor));
          const masked = maskKnnForKMax(
            cachedKnnSelected,
            cityCount,
            limit,
            kMax,
            reusableKnnMasked,
          );
          reusableKnnMasked = masked.scratch;
          const knnForGpu = masked.knn;
          if (
            controls.activeVariants["cone-intersections"] ===
            "cone-intersections-exhaustive"
          ) {
            tConesMeters = computeConeIntersectionsExhaustive({
              cityCount,
              cityNedToEcef: activeCityMatrices,
              rawConeRimEcef: raw.rawConeRimEcef,
              knnSelectedBySector: knnForGpu,
              neighborLimit: limit,
              kSelectedNeighbor: kMax,
              azimuthSampleCount: facetCount,
              coneAlphaByRay: raw.coneAlphaByRay,
              ignoreSteeperEngulfed:
                controls.coneShapeMode === "fastest-terrestrial",
            }).tConesMeters;
          } else {
            tConesMeters = await gpuO7.run(activeProfile, {
              cityCount,
              cityNedToEcef: activeCityMatrices,
              rawConeRimEcef: raw.rawConeRimEcef,
              knnSelectedBySector: knnForGpu,
              neighborLimit: limit,
              kSelectedNeighbor: kMax,
              azimuthSampleCount: facetCount,
              coneAlphaByRay: raw.coneAlphaByRay,
              ignoreSteeperEngulfed:
                controls.coneShapeMode === "fastest-terrestrial",
            });
          }
          if (!cache || !adapter) return;
        }
        const geom = computeConeGeometry({
          cityCount,
          azimuthSampleCount: facetCount,
          cityNedToEcef: activeCityMatrices,
          rawConeRimEcef: raw.rawConeRimEcef,
          coneAlphaByRay: raw.coneAlphaByRay,
          tConesMeters,
          tPaysRadians: tPaysInf,
          coneRestrictionMode: controls.coneRestrictionMode,
        });
        const useSeamStitch =
          cityCount <= 500 && controls.coneRestrictionMode !== "raw";
        const stitched = useSeamStitch
          ? computeConeSeamStitch({
              cityCount,
              azimuthSampleCount: facetCount,
              cityNedToEcef: activeCityMatrices,
              rawConeRimEcef: raw.rawConeRimEcef,
              coneAlphaByRay: raw.coneAlphaByRay,
              coneModeIndexByRay: raw.coneModeIndexByRay,
              coneFinalEcef: geom.coneFinalEcef,
              coneUvs: geom.coneUvs,
              baseIndexBuffer: cachedConeTopo.coneIndexBuffer,
              knnSelectedBySector: cachedKnnSelected,
              neighborLimit: knnBase.neighborLimit,
              kSelectedNeighbor: Math.min(
                knnBase.neighborLimit,
                controls.kSelectedNeighbor,
              ),
              tPaysRadians: tPaysInf,
              coneRestrictionMode: controls.coneRestrictionMode,
              ignoreSteeperEngulfed:
                controls.coneShapeMode === "fastest-terrestrial",
            })
          : null;
        cachedConesEcef = {
          coneFinalEcef: geom.coneFinalEcef,
          coneUvs: geom.coneUvs,
          coneModeIndexByRay: raw.coneModeIndexByRay,
          stitchedPositionsEcef: stitched?.positionsEcef,
          stitchedUvs: stitched?.uvs,
          stitchedModeIndexByVertex: stitched?.modeIndexByVertex,
          stitchedIndexBuffer: stitched?.indexBuffer,
        };
        cachedConesKey = conesKey;
      }
      if (conesDirty || !cachedConesProjected) {
        if (
          cachedConesEcef.stitchedPositionsEcef &&
          cachedConesEcef.stitchedUvs &&
          cachedConesEcef.stitchedModeIndexByVertex &&
          cachedConesEcef.stitchedIndexBuffer
        ) {
          cachedConesProjected = {
            vertices: cachedConesEcef.stitchedPositionsEcef,
            indices: cachedConesEcef.stitchedIndexBuffer,
            uvs: cachedConesEcef.stitchedUvs,
            colors: packStitchedConeColors(
              cachedConesEcef.stitchedModeIndexByVertex,
              prepared,
              controls,
            ),
            gpuProjected: true,
          };
        } else {
          cachedConesProjected = {
            vertices: packUnprojectedCones(
              cityCount,
              facetCount,
              activeCityMatrices,
              cachedConesEcef.coneFinalEcef,
            ),
            indices: cachedConeTopo.coneIndexBuffer,
            uvs: packUnprojectedConeUvs(
              cityCount,
              facetCount,
              activeCityMatrices,
              cachedConesEcef.coneUvs,
            ),
            colors: packConeColors(
              cityCount,
              facetCount,
              cachedConesEcef.coneModeIndexByRay,
              prepared,
              controls,
            ),
            gpuProjected: true,
          };
        }
      }
    }

    if (
      (controls.visibility.curves &&
        (atlas.curveEdgeCount > 0 || controls.showTerrestrialArcs)) ||
      (controls.visibility.cones && controls.coneShapeMode === "deformed")
    ) {
      const useTube = controls.arcThickness > 1;
      const tubeRadialSegments = Math.max(3, Math.round(facetCount / 3));
      if (curvesDirty || !cachedCurvesEcef) {
        const aerialTopo = buildCurveTopology({
          maxCurves: Math.max(1, atlas.curveEdgeCount),
          pointsPerCurve: curvePoints,
          radialSegments: 4,
          curveRenderMode: "polyline",
        });
        const aerialGeom =
          atlas.curveEdgeCount > 0
            ? computeCurveGeometry({
                curveEdgeCount: atlas.curveEdgeCount,
                yearCount: prepared.yearSpan.yearCount,
                yearIndex,
                pointsPerCurve: curvePoints,
                curveBaseControls: baseControls.curveBaseControls,
                curveHeightByEdgeYear: curveHeights.curveHeightByEdgeYear,
                bernsteinWeights: aerialTopo.bernsteinWeights,
              })
            : {
                activeCurveCount: 0,
                pointsPerCurve: curvePoints,
                curveCenterlineEcef: new Float32Array(0),
              };
        const aerialFiltered =
          aerialGeom.activeCurveCount > 0
            ? filterAerialCurves(
                aerialGeom.curveCenterlineEcef,
                curveHeights.curveHeightByEdgeYear,
                prepared.yearSpan.yearCount,
                yearIndex,
                atlas.curveEdgeCount,
                curvePoints,
                atlas.curveModeDenseIndexes,
                prepared,
                controls,
              )
            : {
                count: 0,
                centerlines: new Float32Array(0),
                colors: new Float32Array(0),
              };

        const needsTerrArcs =
          controls.showTerrestrialArcs || controls.coneShapeMode === "deformed";
        const modeIsSmooth = new Uint8Array(prepared.modeCodes.length);
        const modeArcAbove = new Uint8Array(prepared.modeCodes.length);
        for (let m = 0; m < prepared.modeCodes.length; m += 1) {
          if (resolveModeCurveShape(prepared, m, controls) === "smooth") {
            modeIsSmooth[m] = 1;
          }
          const code = prepared.modeCodes[m];
          if (controls.modeArcElevations[code] === "above") {
            modeArcAbove[m] = 1;
          }
        }
        const rawTerrGeom = needsTerrArcs
          ? computeTerrestrialArcs({
              cityNedToEcef: activeCityMatrices,
              edgeOriginIndexes: prepared.edgeOriginIndexes,
              edgeDestIndexes: prepared.edgeDestIndexes,
              edgeModeDenseIndexes: prepared.edgeModeDenseIndexes,
              edgeYearBegins: prepared.edgeYearBegins,
              edgeYearEnds: prepared.edgeYearEnds,
              modeTerrestrialFlags: prepared.modeTerrestrialFlags,
              roadDenseIndex: prepared.roadDenseIndex,
              year: Math.floor(controls.year),
              pointsPerCurve: curvePoints,
              modeAlpha: activeModeAlpha,
              modeCount: speedTable.modeCount,
              yearIndex,
              modeIsSmooth,
              modeArcAbove,
            })
          : {
              activeTerrestrialArcCount: 0,
              pointsPerCurve: curvePoints,
              terrestrialArcCenterlineEcef: new Float32Array(0),
              terrestrialArcModeDenseIndexes: new Uint32Array(0),
            };
        let terrGeom = rawTerrGeom;
        if (rawTerrGeom.activeTerrestrialArcCount > 0) {
          const keep: number[] = [];
          for (let i = 0; i < rawTerrGeom.activeTerrestrialArcCount; i += 1) {
            const mIdx = rawTerrGeom.terrestrialArcModeDenseIndexes[i] ?? 255;
            if (resolveModeCurveShape(prepared, mIdx, controls) !== "ignore") {
              keep.push(i);
            }
          }
          if (keep.length !== rawTerrGeom.activeTerrestrialArcCount) {
            const nextCenter = new Float32Array(keep.length * curvePoints * 4);
            const nextModes = new Uint32Array(keep.length);
            for (let k = 0; k < keep.length; k += 1) {
              const src = keep[k];
              nextModes[k] = rawTerrGeom.terrestrialArcModeDenseIndexes[src];
              nextCenter.set(
                rawTerrGeom.terrestrialArcCenterlineEcef.subarray(
                  src * curvePoints * 4,
                  (src + 1) * curvePoints * 4,
                ),
                k * curvePoints * 4,
              );
            }
            terrGeom = {
              activeTerrestrialArcCount: keep.length,
              pointsPerCurve: curvePoints,
              terrestrialArcCenterlineEcef: nextCenter,
              terrestrialArcModeDenseIndexes: nextModes,
            };
          }
        }
        if (controls.coneShapeMode === "deformed") {
          const roadAlpha = activeAnnualGlobals[yearIndex * 4 + 2] ?? 0;
          const belowIndices: number[] = [];
          for (let i = 0; i < terrGeom.activeTerrestrialArcCount; i += 1) {
            const mIdx = terrGeom.terrestrialArcModeDenseIndexes[i] ?? 255;
            if (modeArcAbove[mIdx] !== 1) belowIndices.push(i);
          }
          const saddleCenter = new Float32Array(
            belowIndices.length * curvePoints * 4,
          );
          const saddleModes = new Uint32Array(belowIndices.length);
          for (let k = 0; k < belowIndices.length; k += 1) {
            const src = belowIndices[k];
            saddleModes[k] = terrGeom.terrestrialArcModeDenseIndexes[src];
            saddleCenter.set(
              terrGeom.terrestrialArcCenterlineEcef.subarray(
                src * curvePoints * 4,
                (src + 1) * curvePoints * 4,
              ),
              k * curvePoints * 4,
            );
          }
          const corridor = computeTerrestrialCorridorSurface({
            activeTerrestrialArcCount: belowIndices.length,
            pointsPerCurve: curvePoints,
            terrestrialArcCenterlineEcef: saddleCenter,
            terrestrialArcModeDenseIndexes: saddleModes,
            cityNedToEcef: activeCityMatrices,
            cityCount,
            roadAlpha,
            profileMode: controls.corridorProfileMode,
            lateralWidthMeters: controls.saddleWidthKm * 1_000,
            crossSectionSteps: Math.max(2, Math.floor(facetCount / 2)),
          });
          cachedCorridorsProjected =
            corridor.vertexCount > 0
              ? {
                  vertices: corridor.positionsEcef,
                  indices: corridor.indexBuffer,
                  uvs: corridor.uvs,
                  colors: controls.useSaddleTexture
                    ? packStitchedConeColors(
                        corridor.modeIndexByVertex,
                        prepared,
                        controls,
                      )
                    : undefined,
                  gpuProjected: true,
                }
              : null;
          if (cachedConesProjected && terrGeom.activeTerrestrialArcCount > 0) {
            cachedConesProjected = {
              ...cachedConesProjected,
              saddleMask: computeConeSaddleOcclusionMask({
                conePositionsEcef: cachedConesProjected.vertices,
                activeTerrestrialArcCount: terrGeom.activeTerrestrialArcCount,
                pointsPerCurve: curvePoints,
                terrestrialArcCenterlineEcef:
                  terrGeom.terrestrialArcCenterlineEcef,
                lateralWidthMeters: controls.saddleWidthKm * 1_000,
              }),
            };
          }
        } else {
          cachedCorridorsProjected = null;
        }
        const terrVisGeom = controls.showTerrestrialArcs
          ? terrGeom
          : {
              activeTerrestrialArcCount: 0,
              pointsPerCurve: curvePoints,
              terrestrialArcCenterlineEcef: new Float32Array(0),
              terrestrialArcModeDenseIndexes: new Uint32Array(0),
            };
        const terrColors =
          terrVisGeom.activeTerrestrialArcCount > 0
            ? packTerrestrialArcColors(
                terrVisGeom.activeTerrestrialArcCount,
                curvePoints,
                terrVisGeom.terrestrialArcModeDenseIndexes,
                prepared,
                controls,
              )
            : new Float32Array(0);

        const totalActive =
          aerialFiltered.count + terrVisGeom.activeTerrestrialArcCount;
        const combinedCenterlines = new Float32Array(
          totalActive * curvePoints * 4,
        );
        const combinedColors = new Float32Array(totalActive * curvePoints * 3);
        const aerialFloats4 = aerialFiltered.count * curvePoints * 4;
        const aerialFloats3 = aerialFiltered.count * curvePoints * 3;
        if (aerialFloats4 > 0) {
          combinedCenterlines.set(aerialFiltered.centerlines, 0);
          combinedColors.set(aerialFiltered.colors, 0);
        }
        if (terrVisGeom.activeTerrestrialArcCount > 0) {
          combinedCenterlines.set(
            terrVisGeom.terrestrialArcCenterlineEcef,
            aerialFloats4,
          );
          combinedColors.set(terrColors, aerialFloats3);
        }

        const renderTopo = buildCurveTopology({
          maxCurves: Math.max(1, totalActive),
          pointsPerCurve: curvePoints,
          radialSegments: tubeRadialSegments,
          curveRenderMode: useTube ? "tube" : "polyline",
        });

        cachedCurvesEcef = {
          activeCurveCount: totalActive,
          pointsPerCurve: curvePoints,
          curveCenterlineEcef: combinedCenterlines,
          curveIndexBuffer: renderTopo.curveIndexBuffer,
          curveModeDenseIndexes: atlas.curveModeDenseIndexes,
        };
        reusableCurveColors = combinedColors;
        cachedCurvesKey = curvesKey;
      }
      if (curvesDirty || !cachedCurvesProjected) {
        const activeCount = cachedCurvesEcef.activeCurveCount;
        const pts = cachedCurvesEcef.pointsPerCurve;
        const segs = Math.max(0, pts - 1);
        if (useTube) {
          const tubeRadius = controls.arcThickness * 100;
          const tubeColorsInput =
            reusableCurveColors ?? new Float32Array(activeCount * pts * 3);
          const tube = packTubeFromCenterlines(
            cachedCurvesEcef.curveCenterlineEcef,
            tubeColorsInput,
            activeCount,
            pts,
            tubeRadialSegments,
            tubeRadius,
          );
          const withSpheres = appendEndpointSpheres(
            tube.vertices,
            tube.colors,
            cachedCurvesEcef.curveIndexBuffer,
            activeCount * segs * tubeRadialSegments * 6,
            cachedCurvesEcef.curveCenterlineEcef,
            tubeColorsInput,
            activeCount,
            pts,
            tubeRadialSegments,
            tubeRadius,
          );
          cachedCurvesProjected = {
            vertices: withSpheres.vertices,
            indices: withSpheres.indices,
            colors: withSpheres.colors,
            drawIndexCount: withSpheres.drawIndexCount,
            gpuProjected: true,
            isLineList: false,
          };
        } else {
          cachedCurvesProjected = {
            vertices: packUnprojectedCurves(
              Math.max(1, activeCount),
              activeCount,
              pts,
              cachedCurvesEcef.curveCenterlineEcef,
            ),
            indices: cachedCurvesEcef.curveIndexBuffer,
            colors:
              reusableCurveColors ?? new Float32Array(activeCount * pts * 3),
            drawIndexCount: activeCount * segs * 2,
            gpuProjected: true,
            isLineList: true,
          };
        }
      }
    }

    if (controls.visibility.cities && cityCount > 0 && !cachedCitiesProjected) {
      const verts = new Float32Array(cityCount * 3);
      for (let c = 0; c < cityCount; c += 1) {
        verts[c * 3 + 0] = cityNedToEcef[c * 16 + 12];
        verts[c * 3 + 1] = cityNedToEcef[c * 16 + 13];
        verts[c * 3 + 2] = cityNedToEcef[c * 16 + 14];
      }
      cachedCitiesProjected = {
        vertices: verts,
        indices: new Uint32Array(0),
        entityCount: cityCount,
        gpuProjected: true,
      };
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
      corridors:
        controls.visibility.cones && controls.coneShapeMode === "deformed"
          ? (cachedCorridorsProjected ?? undefined)
          : undefined,
      curves: controls.visibility.curves
        ? (cachedCurvesProjected ?? undefined)
        : undefined,
      cities: controls.visibility.cities
        ? (cachedCitiesProjected ?? undefined)
        : undefined,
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
      frameDatasetCentroid(controls, controls.autoFitScreen, true);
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
      if (activeKind === kind) return;
      rendererReady = ensureBackend(kind).then(() => {
        invalidateStageCaches();
        if (cache && lastControls) {
          frameDatasetCentroid();
          this.renderControls(lastControls);
        }
      });
    },

    setProfile(profile: ComputeProfile): void {
      if (activeProfile === profile) return;
      activeProfile = profile;
      cachedConesKey = "";
      if (cache && lastControls) {
        this.renderControls(lastControls);
      }
    },

    setDataset(
      prepared: PreparedDataset,
      geojson: unknown | null,
    ): ViewportDatasetMetrics {
      rendererReady = ensureBackend(activeKind);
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
      const activeYearsByMode = modes.map((_, m) => {
        const pts = prepared.modeSpeedSeries.get(m);
        if (!pts || pts.length === 0) {
          return {
            startYear: prepared.yearSpan.firstYear,
            endYear: prepared.yearSpan.lastYear,
          };
        }
        let startYear = Number.POSITIVE_INFINITY;
        let endYear = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < pts.length; i += 1) {
          if (pts[i].year < startYear) startYear = pts[i].year;
          if (pts[i].year > endYear) endYear = pts[i].year;
        }
        return { startYear, endYear };
      });
      const speedTable = computeSpeedAlphaTable({
        firstYear: prepared.yearSpan.firstYear,
        lastYear: prepared.yearSpan.lastYear,
        roadModeDenseIndex: prepared.roadDenseIndex,
        modes,
        speedSeries,
        activeYearsByMode,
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

      let countryMesh: ExtrudedCountryCache | null = null;
      let tPaysRadians: Float32Array = new Float32Array(cityCount * 360).fill(
        Number.POSITIVE_INFINITY,
      );
      if (geojson) {
        const contours = buildContourNVectors(geojson, {
          maxSegmentRad: 0.05,
        });
        const countryTopo = tessellateContours(contours, {
          spacingRadians: 0.02,
        });
        countryMesh = buildExtrudedCountryMesh(countryTopo);
        const cityContourIndex = computeCityContourIndexes(
          prepared.cityLonLatRadians,
          contours,
        );
        tPaysRadians = computeBorderRaycastTpays({
          cityCount,
          cityNedToEcef,
          cityContourIndex,
          contourPoints: contours.contourPoints,
          contourMeta: contours.contourMeta,
        }).tPaysRadians;
      }

      cache = {
        prepared,
        cityCount,
        cityNedToEcef,
        knnBase,
        speedTable,
        speedInput: { modes, speedSeries, activeYearsByMode },
        excludedModesKey: "",
        atlas,
        baseControls,
        curveHeights,
        tPaysInf: tPaysRadians,
        countryMesh,
      };
      invalidateStageCaches();
      void rendererReady.then(() => {
        if (!cache) return;
        frameDatasetCentroid();
        if (pendingControls) flushPendingControls();
      });
      return {
        coneLengthMeters: knnBase.coneLengthMeters,
        coneLengthRatio: knnBase.coneLengthMeters / EARTH_RADIUS_METERS,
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

    focusCity(cityCode: number): void {
      if (!cache) return;
      const idx = cache.prepared.cityIndexByCode.get(cityCode);
      if (idx === undefined) return;
      const x = cache.cityNedToEcef[idx * 16 + 12];
      const y = cache.cityNedToEcef[idx * 16 + 13];
      const z = cache.cityNedToEcef[idx * 16 + 14];
      framePoint(x, y, z, Math.max(80_000, cache.knnBase.coneLengthMeters));
    },

    exportModelObj(options?: {
      includeCountries?: boolean;
    }): Uint8Array | null {
      if (!cache || !lastControls) return null;
      return exportSceneToZip({
        projection: {
          start: lastControls.projectionStart,
          end: lastControls.projectionEnd,
          percent: lastControls.projectionPercent,
        },
        zCoeff: lastControls.zCoeff,
        includeCountries: options?.includeCountries ?? true,
        countries: cachedCountriesProjected,
        cones: cachedConesProjected,
        saddles:
          lastControls.coneShapeMode === "deformed"
            ? cachedCorridorsProjected
            : null,
        curves: cachedCurvesEcef
          ? {
              activeCurveCount: cachedCurvesEcef.activeCurveCount,
              pointsPerCurve: cachedCurvesEcef.pointsPerCurve,
              vertices: packUnprojectedCurves(
                Math.max(1, cachedCurvesEcef.activeCurveCount),
                cachedCurvesEcef.activeCurveCount,
                cachedCurvesEcef.pointsPerCurve,
                cachedCurvesEcef.curveCenterlineEcef,
              ),
            }
          : null,
      });
    },

    exportModelGlb(options?: {
      includeCountries?: boolean;
    }): Uint8Array | null {
      if (!cache || !lastControls) return null;
      return exportSceneToGlb({
        projection: {
          start: lastControls.projectionStart,
          end: lastControls.projectionEnd,
          percent: lastControls.projectionPercent,
        },
        zCoeff: lastControls.zCoeff,
        includeCountries: options?.includeCountries ?? true,
        countries: cachedCountriesProjected,
        cones: cachedConesProjected,
        saddles:
          lastControls.coneShapeMode === "deformed"
            ? cachedCorridorsProjected
            : null,
        curves: cachedCurvesEcef
          ? {
              activeCurveCount: cachedCurvesEcef.activeCurveCount,
              pointsPerCurve: cachedCurvesEcef.pointsPerCurve,
              vertices: packUnprojectedCurves(
                Math.max(1, cachedCurvesEcef.activeCurveCount),
                cachedCurvesEcef.activeCurveCount,
                cachedCurvesEcef.pointsPerCurve,
                cachedCurvesEcef.curveCenterlineEcef,
              ),
            }
          : null,
      });
    },

    clear(): void {
      cache = null;
      invalidateStageCaches();
      clearLabelsOverlay();
      adapter?.clearPrimitives();
    },

    dispose(): void {
      cache = null;
      invalidateStageCaches();
      clearLabelsOverlay();
      labelCanvas?.remove();
      labelCanvas = null;
      labelCtx = null;
      gpuO7.dispose();
      disposeBackend();
    },

    getMetersPerPixel(): number {
      const { height } = syncCanvasSize();
      const h = Math.max(1, height);
      if (activeKind === "three" && threeCamera && threeControls) {
        if (threeNs && threeCamera instanceof threeNs.OrthographicCamera) {
          return (
            Math.abs(threeCamera.top - threeCamera.bottom) /
            (Math.max(1e-3, threeCamera.zoom) * h)
          );
        }
        const dist = threeCamera.position.distanceTo(threeControls.target);
        return (2 * dist * Math.tan((45 * Math.PI) / 360)) / h;
      }
      if (activeKind === "babylon" && babylonCamera) {
        if (
          babylonCameraConst &&
          babylonCamera.mode === babylonCameraConst.ORTHOGRAPHIC_CAMERA &&
          babylonCamera.orthoTop !== null &&
          babylonCamera.orthoBottom !== null
        ) {
          return (
            Math.abs(babylonCamera.orthoTop - babylonCamera.orthoBottom) / h
          );
        }
        return (
          (2 *
            babylonCamera.radius *
            Math.tan((babylonCamera.fov || 0.8) * 0.5)) /
          h
        );
      }
      return 10_000;
    },

    getYearAngleMetrics(
      year: number,
      modeCurveShapes?: Readonly<Record<number, ModeCurveShape>>,
    ): YearAngleMetrics | null {
      if (!cache) return null;
      ensureExcludedSpeedTable(modeCurveShapes);
      const { prepared, speedTable } = cache;
      const clampedYear = Math.max(
        prepared.yearSpan.firstYear,
        Math.min(prepared.yearSpan.lastYear, Math.round(year)),
      );
      const yi = Math.max(
        0,
        Math.min(
          speedTable.yearCount - 1,
          clampedYear - prepared.yearSpan.firstYear,
        ),
      );
      const gBase = yi * 4;
      const vMaxMps = speedTable.annualGlobals[gBase + 0] ?? 0;
      const vRoadMps = speedTable.annualGlobals[gBase + 1] ?? 0;
      const roadAlphaRadians = speedTable.annualGlobals[gBase + 2] ?? 0;
      const modeSpeeds: YearAngleModeSpeed[] = [];
      const rowOffset = yi * speedTable.modeCount;
      for (let m = 0; m < speedTable.modeCount; m += 1) {
        const speedMps = speedTable.modeSpeedMps[rowOffset + m] ?? -1;
        const active = speedMps >= 0;
        const alphaRad = speedTable.modeAlpha[rowOffset + m] ?? 0;
        modeSpeeds.push({
          code: prepared.modeCodes[m] ?? m,
          name: prepared.modeNames[m] ?? `Mode ${prepared.modeCodes[m]}`,
          terrestrial: prepared.modeTerrestrialFlags[m] === 1,
          isRoad: m === prepared.roadDenseIndex,
          active,
          speedKph: active ? speedMps * 3.6 : null,
          alphaDeg: active ? (alphaRad * 180) / Math.PI : null,
        });
      }
      return {
        year: clampedYear,
        roadAlphaRadians,
        vMaxKph: vMaxMps * 3.6,
        vRoadKph: vRoadMps * 3.6,
        modeSpeeds,
      };
    },
    captureCanvasPng(scaleFactor: 1 | 2 | 4) {
      const sz = syncCanvasSize();
      if (
        activeKind === "three" &&
        threeRenderer &&
        threeScene &&
        threeCamera
      ) {
        const prevRatio = threeRenderer.getPixelRatio();
        threeRenderer.setPixelRatio(scaleFactor);
        threeRenderer.setSize(sz.width, sz.height, false);
        threeRenderer.render(threeScene, threeCamera);
        const dataUrl = canvas.toDataURL("image/png");
        const outW = canvas.width;
        const outH = canvas.height;
        threeRenderer.setPixelRatio(prevRatio);
        threeRenderer.setSize(sz.width, sz.height, false);
        threeRenderer.render(threeScene, threeCamera);
        return { dataUrl, width: outW, height: outH };
      }
      if (activeKind === "babylon" && babylonEngine && babylonScene) {
        const prevScale = babylonEngine.getHardwareScalingLevel();
        babylonEngine.setHardwareScalingLevel(1 / scaleFactor);
        babylonEngine.resize();
        babylonScene.render();
        const dataUrl = canvas.toDataURL("image/png");
        const outW = canvas.width;
        const outH = canvas.height;
        babylonEngine.setHardwareScalingLevel(prevScale);
        babylonEngine.resize();
        babylonScene.render();
        return { dataUrl, width: outW, height: outH };
      }
      return null;
    },
    getCameraSnapshot(): CameraSnapshot | null {
      if (activeKind === "three" && threeCamera && threeControls) {
        const pos = threeCamera.position;
        const tgt = threeControls.target;
        return {
          mode: activeCameraMode,
          position: [pos.x, pos.y, pos.z],
          target: [tgt.x, tgt.y, tgt.z],
          orthoHalfHeight: threeOrthoCamera
            ? Math.abs(threeOrthoCamera.top)
            : undefined,
        };
      }
      if (activeKind === "babylon" && babylonCamera) {
        const pos = babylonCamera.position;
        const tgt = babylonCamera.target;
        return {
          mode: activeCameraMode,
          position: [pos.x, pos.y, pos.z],
          target: [tgt.x, tgt.y, tgt.z],
          alpha: babylonCamera.alpha,
          beta: babylonCamera.beta,
          radius: babylonCamera.radius,
        };
      }
      return null;
    },
    applyCameraSnapshot(snap: CameraSnapshot): void {
      syncCameraMode(snap.mode);
      if (activeKind === "three" && threeCamera && threeControls) {
        threeCamera.position.set(
          snap.position[0],
          snap.position[1],
          snap.position[2],
        );
        threeControls.target.set(
          snap.target[0],
          snap.target[1],
          snap.target[2],
        );
        if (
          threeOrthoCamera &&
          snap.orthoHalfHeight !== undefined &&
          snap.orthoHalfHeight > 0
        ) {
          const sz = syncCanvasSize();
          const aspect = sz.width / Math.max(1, sz.height);
          threeOrthoCamera.top = snap.orthoHalfHeight;
          threeOrthoCamera.bottom = -snap.orthoHalfHeight;
          threeOrthoCamera.left = -snap.orthoHalfHeight * aspect;
          threeOrthoCamera.right = snap.orthoHalfHeight * aspect;
          threeOrthoCamera.updateProjectionMatrix();
        }
        threeControls.update();
      } else if (activeKind === "babylon" && babylonCamera) {
        const bCam = babylonCamera;
        bCam.target.x = snap.target[0];
        bCam.target.y = snap.target[1];
        bCam.target.z = snap.target[2];
        if (
          snap.alpha !== undefined &&
          snap.beta !== undefined &&
          snap.radius !== undefined
        ) {
          bCam.alpha = snap.alpha;
          bCam.beta = snap.beta;
          bCam.radius = snap.radius;
        }
      }
    },
    pickCityAtScreen(
      clientX: number,
      clientY: number,
      maxRadiusPx = 20,
    ): { cityIndex: number; cityCode: number; cityName: string } | null {
      if (!cache || !lastControls) return null;
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const { width, height } = syncCanvasSize();
      const projection = {
        start: lastControls.projectionStart,
        end: lastControls.projectionEnd,
        percent: lastControls.projectionPercent,
      };
      let bestIdx = -1;
      let bestDist = maxRadiusPx;
      for (let c = 0; c < cache.cityCount; c += 1) {
        const pt = projectCityToScreen(c, width, height, projection);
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
    setCrossSectionCities(
      cityAIndex: number | null,
      cityBIndex: number | null,
    ): void {
      crossSectionCityA = cityAIndex;
      crossSectionCityB = cityBIndex;
      drawLabelsOverlay();
    },
    getCrossSectionData(
      cityAIndex: number,
      cityBIndex: number,
      year: number,
      coneShapeMode: ConeShapeMode,
      modeCurveShapes?: Readonly<Record<number, ModeCurveShape>>,
      modeColors?: Readonly<Record<number, string>>,
    ): CrossSection2DResult | null {
      if (!cache) return null;
      ensureExcludedSpeedTable(modeCurveShapes);
      const { prepared, cityNedToEcef, atlas: edgeAtlas, speedTable } = cache;
      const clampedYear = Math.max(
        prepared.yearSpan.firstYear,
        Math.min(prepared.yearSpan.lastYear, Math.round(year)),
      );
      const yi = Math.max(
        0,
        Math.min(
          speedTable.yearCount - 1,
          clampedYear - prepared.yearSpan.firstYear,
        ),
      );
      const roadAlpha = speedTable.annualGlobals[yi * 4 + 2] ?? 0;

      const resolveCityAlpha = (cIdx: number): number => {
        if (coneShapeMode !== "fastest-terrestrial") return roadAlpha;
        let best = roadAlpha;
        const off = edgeAtlas.edgeRangesByCity[cIdx * 2] ?? 0;
        const cnt = edgeAtlas.edgeRangesByCity[cIdx * 2 + 1] ?? 0;
        for (let k = 0; k < cnt; k += 1) {
          const e = off + k;
          const m = edgeAtlas.terrestrialModeDenseIndexes[e];
          if (prepared.modeTerrestrialFlags[m] !== 1) continue;
          const yb = edgeAtlas.terrestrialYearBegin[e];
          const ye = edgeAtlas.terrestrialYearEnd[e];
          if (clampedYear < yb || clampedYear > ye) continue;
          const a = speedTable.modeAlpha[yi * speedTable.modeCount + m] ?? -1;
          if (a >= 0 && a < best) best = a;
        }
        return best;
      };

      // Find fastest active terrestrial edge connecting A and B
      let bestEdgeAlpha: number | undefined;
      let bestEdgeModeName: string | undefined;
      let bestEdgeColor: string | undefined;
      let bestEdgeSmooth = false;
      const offA = edgeAtlas.edgeRangesByCity[cityAIndex * 2] ?? 0;
      const cntA = edgeAtlas.edgeRangesByCity[cityAIndex * 2 + 1] ?? 0;
      for (let k = 0; k < cntA; k += 1) {
        const e = offA + k;
        if (edgeAtlas.terrestrialDestIndexes[e] !== cityBIndex) continue;
        const m = edgeAtlas.terrestrialModeDenseIndexes[e];
        if (
          m === prepared.roadDenseIndex ||
          prepared.modeTerrestrialFlags[m] !== 1
        ) {
          continue;
        }
        if (
          clampedYear < edgeAtlas.terrestrialYearBegin[e] ||
          clampedYear > edgeAtlas.terrestrialYearEnd[e]
        ) {
          continue;
        }
        const a = speedTable.modeAlpha[yi * speedTable.modeCount + m] ?? -1;
        if (a >= 0 && (bestEdgeAlpha === undefined || a < bestEdgeAlpha)) {
          bestEdgeAlpha = a;
          const code = prepared.modeCodes[m] ?? m;
          bestEdgeModeName = prepared.modeNames[m] ?? `Mode ${code}`;
          bestEdgeColor = modeColors?.[code];
          bestEdgeSmooth = modeCurveShapes?.[code] === "smooth";
        }
      }

      return computeCrossSection2D({
        cityAIndex,
        cityBIndex,
        cityAName:
          prepared.cityNames[cityAIndex] ??
          `#${prepared.cityCodes[cityAIndex]}`,
        cityBName:
          prepared.cityNames[cityBIndex] ??
          `#${prepared.cityCodes[cityBIndex]}`,
        cityNedToEcef,
        alphaARad: resolveCityAlpha(cityAIndex),
        alphaBRad: resolveCityAlpha(cityBIndex),
        activeEdgeAlphaRad: bestEdgeAlpha,
        activeEdgeModeName: bestEdgeModeName,
        activeEdgeColor: bestEdgeColor,
        activeEdgeSmooth: bestEdgeSmooth,
      });
    },
    getVariantGroups(): readonly VariantGroupState[] {
      const variantGroups = extractVariantGroups([
        o7Manifest as GeneratorManifest,
        exhaustiveManifest as GeneratorManifest,
        mdsManifest as GeneratorManifest,
        azimuthalManifest as GeneratorManifest,
      ]);
      return [...variantGroups.values()].map((def) => ({
        group: def.group,
        discriminant: def.discriminant,
        activeGeneratorId:
          lastControls?.activeVariants[def.group] ?? def.defaultGeneratorId,
        options: def.options,
      }));
    },
    async benchmarkConeVariants(controls: UiControlsState) {
      if (!cache) return null;
      const { prepared, cityNedToEcef, knnBase, atlas, speedTable } = cache;
      const yi = Math.max(
        0,
        Math.min(
          speedTable.yearCount - 1,
          Math.floor(controls.year) - prepared.yearSpan.firstYear,
        ),
      );
      const facetCount = controls.coneFacetCount;
      const coneSlopeMode =
        controls.coneShapeMode === "fastest-terrestrial"
          ? "fastest-terrestrial"
          : "road-only";
      const raw = computeRawCones({
        cityCount: cache.cityCount,
        cityNedToEcef,
        annualGlobals: speedTable.annualGlobals,
        modeAlpha: speedTable.modeAlpha,
        modeCount: speedTable.modeCount,
        yearIndex: yi,
        year: Math.floor(controls.year),
        edgeRangesByCity: atlas.edgeRangesByCity,
        terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
        terrestrialYearBegin: atlas.terrestrialYearBegin,
        terrestrialYearEnd: atlas.terrestrialYearEnd,
        terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
        coneLengthMeters: Math.max(
          knnBase.coneLengthMeters,
          EARTH_RADIUS_METERS * 2,
        ),
        attenuationRadians: Math.PI / 9,
        azimuthSampleCount: facetCount,
        coneShapeMode: coneSlopeMode,
      });
      const knnRegroup = regroupKnnBySectorCount({
        cityCount: cache.cityCount,
        neighborLimit: knnBase.neighborLimit,
        neighborIndexes: knnBase.neighborIndexes,
        neighborDistancesRadians: knnBase.neighborDistancesRadians,
        neighborAzimuthBits: knnBase.neighborAzimuthBits,
        neighborCounts: knnBase.neighborCounts,
        coneSectorCount: controls.coneSectorCount,
      });
      const limit = knnBase.neighborLimit;
      const kMax = Math.max(0, Math.min(limit, controls.kSelectedNeighbor));
      const { knn: knnForGpu } = maskKnnForKMax(
        knnRegroup.knnSelectedBySector,
        cache.cityCount,
        limit,
        kMax,
      );
      const input = {
        cityCount: cache.cityCount,
        cityNedToEcef,
        rawConeRimEcef: raw.rawConeRimEcef,
        knnSelectedBySector: knnForGpu,
        neighborLimit: limit,
        kSelectedNeighbor: kMax,
        azimuthSampleCount: facetCount,
        coneAlphaByRay: raw.coneAlphaByRay,
        ignoreSteeperEngulfed: controls.coneShapeMode === "fastest-terrestrial",
      };
      const t0 = performance.now();
      const o7Out =
        controls.coneShapeMode === "fastest-terrestrial"
          ? computeConeIntersectionsO7(input).tConesMeters
          : await gpuO7.run(activeProfile, input);
      const o7Ms = performance.now() - t0;
      const t1 = performance.now();
      const exhOut = computeConeIntersectionsExhaustive(input).tConesMeters;
      const exhaustiveMs = performance.now() - t1;
      let maxDiffMeters = 0;
      for (let i = 0; i < o7Out.length; i += 1) {
        const a = o7Out[i];
        const b = exhOut[i];
        if (Number.isFinite(a) && Number.isFinite(b)) {
          maxDiffMeters = Math.max(maxDiffMeters, Math.abs(a - b));
        }
      }
      return { o7Ms, exhaustiveMs, maxDiffMeters };
    },
  };
}
