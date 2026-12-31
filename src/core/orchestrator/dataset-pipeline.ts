/**
 * @module src/core/orchestrator/dataset-pipeline
 * Dataset-scope generator pipeline (`static-city-matrices`, `cone-length-knn-base`,
 * `speed-alpha-table`, `edge-transport-atlas`, `curve-base-controls`,
 * `curve-height-precompute`, `contour-nvectors`, `country-tessellation`,
 * `city-contour-index`, `border-raycast-tpays`) driven through
 * `CoreOrchestrator.replayNow()` with zero direct generator imports.
 */

import type { Orchestrator } from "../../contracts/index.js";
import type { tessellateContours } from "../../geometry/spherical.js";
import type { PreparedDataset } from "../data/preparation.js";

/** Earth mean radius in meters (`REQ-GEO-001`). */
const EARTH_RADIUS_METERS = 6_371_000;

/** Compact KNN base pool produced by `cone-length-knn-base`. */
export interface KnnBasePoolPayload {
  readonly coneLengthMeters: number;
  readonly neighborLimit: number;
  readonly neighborIndexes: Int32Array;
  readonly neighborDistancesRadians: Float32Array;
  readonly neighborAzimuthBits: Uint32Array;
  readonly neighborCounts: Uint8Array;
}

/** Compact annual speed & alpha lookup tables produced by `speed-alpha-table`. */
export interface SpeedAlphaTablePayload {
  readonly annualGlobals: Float32Array;
  readonly modeSpeedMps: Float32Array;
  readonly modeAlpha: Float32Array;
  readonly yearCount: number;
  readonly modeCount: number;
}

/** Static edge transport atlas produced by `edge-transport-atlas`. */
export interface EdgeTransportAtlasPayload {
  readonly curveEdgeCount: number;
  readonly curveOriginIndexes: Uint32Array;
  readonly curveDestIndexes: Uint32Array;
  readonly curveModeDenseIndexes: Uint32Array;
  readonly curveYearBegin: Int32Array;
  readonly curveYearEnd: Int32Array;
  readonly curveThetaRadians: Float32Array;
  readonly edgeRangesByCity: Uint32Array;
  readonly terrestrialOriginIndexes: Uint32Array;
  readonly terrestrialDestIndexes: Uint32Array;
  readonly terrestrialModeDenseIndexes: Uint32Array;
  readonly terrestrialYearBegin: Int32Array;
  readonly terrestrialYearEnd: Int32Array;
}

/** Prepared static GPU/scene cache built once per loaded dataset. */
export interface PreparedGpuSceneCache<TCountryMesh> {
  readonly prepared: PreparedDataset;
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array;
  readonly knnBase: KnnBasePoolPayload;
  speedTable: SpeedAlphaTablePayload;
  excludedModesKey: string;
  readonly atlas: EdgeTransportAtlasPayload;
  readonly baseControls: { readonly curveBaseControls: Float32Array };
  curveHeights: { readonly curveHeightByEdgeYear: Float32Array };
  readonly tPaysInf: Float32Array;
  readonly countryMesh: TCountryMesh | null;
}

const syncedCaches = new WeakMap<object, WeakSet<Orchestrator>>();

function markCacheSynced(cache: object, orchestrator: Orchestrator): void {
  let set = syncedCaches.get(cache);
  if (!set) {
    set = new WeakSet<Orchestrator>();
    syncedCaches.set(cache, set);
  }
  set.add(orchestrator);
}

/**
 * Executes the dataset-scope generator DAG via `CoreOrchestrator.replayNow()`
 * to produce `PreparedGpuSceneCache`.
 */
export async function buildPreparedGpuSceneCache<TCountryMesh>(
  orchestrator: Orchestrator,
  prepared: PreparedDataset,
  geojson: unknown,
  buildCountryMesh: (
    countryTopo: ReturnType<typeof tessellateContours>,
  ) => TCountryMesh,
): Promise<PreparedGpuSceneCache<TCountryMesh>> {
  const cityCount = prepared.cityCodes.length;
  const modeCount = prepared.modeCodes.length;

  orchestrator.setResourcePayload?.("preparedData", prepared);
  orchestrator.setResourcePayload?.("cityCount", cityCount);
  orchestrator.setResourcePayload?.(
    "cityLonLatRadians",
    prepared.cityLonLatRadians,
  );
  orchestrator.setResourcePayload?.(
    "modeTerrestrialFlags",
    prepared.modeTerrestrialFlags,
  );
  if (geojson) {
    orchestrator.setResourcePayload?.("geojsonContours", geojson);
  }
  orchestrator.setParameter?.("earthRadius", EARTH_RADIUS_METERS);
  orchestrator.setParameter?.("maxSegmentRad", 0.05);
  orchestrator.setParameter?.("countryInteriorPointSpacing", 0.02);
  orchestrator.setParameter?.("firstYear", prepared.yearSpan.firstYear);
  orchestrator.setParameter?.("yearCount", prepared.yearSpan.yearCount);
  orchestrator.setParameter?.("modeCount", modeCount);
  orchestrator.setParameter?.("excludedModeDenseIndexes", []);

  await orchestrator.replayNow?.([
    "dataset",
    "preparedData",
    "cityLonLatRadians",
    ...(geojson ? ["geojsonContours"] : []),
  ]);

  const cityNedToEcef =
    orchestrator.getResourcePayload?.<Float64Array>("cityNedToEcef") ??
    new Float64Array(cityCount * 16);
  const knnBase = orchestrator.getResourcePayload?.<KnnBasePoolPayload>(
    "knnBasePool",
  ) ?? {
    coneLengthMeters: 0,
    neighborLimit: 0,
    neighborIndexes: new Int32Array(0),
    neighborDistancesRadians: new Float32Array(0),
    neighborAzimuthBits: new Uint32Array(0),
    neighborCounts: new Uint8Array(cityCount),
  };
  const annualGlobals =
    orchestrator.getResourcePayload?.<Float32Array>("annualGlobals") ??
    new Float32Array(prepared.yearSpan.yearCount);
  const modeSpeedMps =
    orchestrator.getResourcePayload?.<Float32Array>("modeSpeedMps") ??
    new Float32Array(prepared.yearSpan.yearCount * modeCount);
  const modeAlpha =
    orchestrator.getResourcePayload?.<Float32Array>("modeAlpha") ??
    new Float32Array(prepared.yearSpan.yearCount * modeCount);
  const atlas = orchestrator.getResourcePayload?.<EdgeTransportAtlasPayload>(
    "edgeAtlasStatic",
  ) ?? {
    curveEdgeCount: 0,
    curveOriginIndexes: new Uint32Array(0),
    curveDestIndexes: new Uint32Array(0),
    curveModeDenseIndexes: new Uint32Array(0),
    curveYearBegin: new Int32Array(0),
    curveYearEnd: new Int32Array(0),
    curveThetaRadians: new Float32Array(0),
    edgeRangesByCity: new Uint32Array(cityCount + 1),
    terrestrialOriginIndexes: new Uint32Array(0),
    terrestrialDestIndexes: new Uint32Array(0),
    terrestrialModeDenseIndexes: new Uint32Array(0),
    terrestrialYearBegin: new Int32Array(0),
    terrestrialYearEnd: new Int32Array(0),
  };
  const curveBaseControls =
    orchestrator.getResourcePayload?.<Float32Array>("curveBaseControls") ??
    new Float32Array(atlas.curveEdgeCount * 16);
  const curveHeightByEdgeYear =
    orchestrator.getResourcePayload?.<Float32Array>("curveHeightByEdgeYear") ??
    new Float32Array(atlas.curveEdgeCount * prepared.yearSpan.yearCount);

  let countryMesh: TCountryMesh | null = null;
  let tPaysRadians: Float32Array<ArrayBufferLike> = new Float32Array(
    cityCount * 360,
  ).fill(Number.POSITIVE_INFINITY);
  if (geojson) {
    const countryTopo = orchestrator.getResourcePayload?.<
      ReturnType<typeof tessellateContours>
    >("countryMeshTopology");
    if (countryTopo) {
      countryMesh = buildCountryMesh(countryTopo);
      const cm = countryMesh as {
        countryInputVertices?: Float32Array;
        vertexCount?: number;
      } | null;
      if (cm?.countryInputVertices) {
        orchestrator.setResourcePayload?.(
          "countryInputVertices",
          cm.countryInputVertices,
        );
      }
      if (typeof cm?.vertexCount === "number") {
        orchestrator.setResourcePayload?.("vertexCount", cm.vertexCount);
      }
    }
    const raycasted =
      orchestrator.getResourcePayload?.<Float32Array>("tPaysRadians");
    if (raycasted) {
      tPaysRadians = raycasted;
    }
  }

  orchestrator.setParameter?.("maxCurves", Math.max(1, atlas.curveEdgeCount));
  orchestrator.setParameter?.("neighborLimit", knnBase.neighborLimit);

  const cache: PreparedGpuSceneCache<TCountryMesh> = {
    prepared,
    cityCount,
    cityNedToEcef,
    knnBase,
    speedTable: {
      annualGlobals,
      modeSpeedMps,
      modeAlpha,
      yearCount: prepared.yearSpan.yearCount,
      modeCount,
    },
    excludedModesKey: "",
    atlas,
    baseControls: { curveBaseControls },
    curveHeights: { curveHeightByEdgeYear },
    tPaysInf: tPaysRadians,
    countryMesh,
  };
  markCacheSynced(cache, orchestrator);
  return cache;
}

/**
 * Recomputes `speedTable` and `curveHeights` via `CoreOrchestrator.replayNow()`
 * when the set of ignored (`"ignore"`) transport modes changes.
 */
export async function syncExcludedSpeedTable<TCountryMesh>(
  orchestrator: Orchestrator,
  cache: PreparedGpuSceneCache<TCountryMesh>,
  modeCurveShapes: Readonly<Record<number, "smooth" | "broken" | "ignore">>,
): Promise<boolean> {
  const excluded: number[] = [];
  for (let m = 0; m < cache.prepared.modeCodes.length; m += 1) {
    if (
      m !== cache.prepared.roadDenseIndex &&
      modeCurveShapes[cache.prepared.modeCodes[m]] === "ignore"
    ) {
      excluded.push(m);
    }
  }
  const key = excluded.join(",");
  if (key === cache.excludedModesKey) return false;
  cache.excludedModesKey = key;

  syncDatasetCacheToOrchestrator(cache, orchestrator);
  orchestrator.setParameter?.("excludedModeDenseIndexes", excluded);
  await orchestrator.replayNow?.(["excludedModeDenseIndexes"]);

  const annualGlobals =
    orchestrator.getResourcePayload?.<Float32Array>("annualGlobals") ??
    cache.speedTable.annualGlobals;
  const modeSpeedMps =
    orchestrator.getResourcePayload?.<Float32Array>("modeSpeedMps") ??
    cache.speedTable.modeSpeedMps;
  const modeAlpha =
    orchestrator.getResourcePayload?.<Float32Array>("modeAlpha") ??
    cache.speedTable.modeAlpha;
  const curveHeightByEdgeYear =
    orchestrator.getResourcePayload?.<Float32Array>("curveHeightByEdgeYear") ??
    cache.curveHeights.curveHeightByEdgeYear;

  cache.speedTable = {
    annualGlobals,
    modeSpeedMps,
    modeAlpha,
    yearCount: cache.speedTable.yearCount,
    modeCount: cache.speedTable.modeCount,
  };
  cache.curveHeights = { curveHeightByEdgeYear };
  return true;
}

/**
 * Seeds dataset-scope prepared arrays into `CoreOrchestrator`'s
 * `ResourceRegistry` once per `(cache, orchestrator)` pair when switching
 * profiles/orchestrator instances.
 */
export function syncDatasetCacheToOrchestrator<TCountryMesh>(
  cache: PreparedGpuSceneCache<TCountryMesh>,
  orchestrator: Orchestrator,
): void {
  if (!orchestrator.setResourcePayload) return;
  if (syncedCaches.get(cache)?.has(orchestrator)) return;
  markCacheSynced(cache, orchestrator);

  orchestrator.setResourcePayload("cityCount", cache.cityCount);
  orchestrator.setResourcePayload("cityNedToEcef", cache.cityNedToEcef);
  orchestrator.setResourcePayload(
    "coneLengthMeters",
    cache.knnBase.coneLengthMeters,
  );
  orchestrator.setResourcePayload("neighborLimit", cache.knnBase.neighborLimit);
  orchestrator.setResourcePayload(
    "neighborIndexes",
    cache.knnBase.neighborIndexes,
  );
  orchestrator.setResourcePayload(
    "neighborDistancesRadians",
    cache.knnBase.neighborDistancesRadians,
  );
  orchestrator.setResourcePayload(
    "neighborAzimuthBits",
    cache.knnBase.neighborAzimuthBits,
  );
  orchestrator.setResourcePayload(
    "neighborCounts",
    cache.knnBase.neighborCounts,
  );
  orchestrator.setResourcePayload(
    "annualGlobals",
    cache.speedTable.annualGlobals,
  );
  orchestrator.setResourcePayload("modeAlpha", cache.speedTable.modeAlpha);
  orchestrator.setResourcePayload(
    "modeSpeedMps",
    cache.speedTable.modeSpeedMps,
  );
  orchestrator.setResourcePayload("modeCount", cache.speedTable.modeCount);
  orchestrator.setResourcePayload("tPaysRadians", cache.tPaysInf);
  orchestrator.setResourcePayload("knnBasePool", cache.knnBase);
  orchestrator.setResourcePayload("edgeAtlasStatic", cache.atlas);
  orchestrator.setResourcePayload(
    "edgeRangesByCity",
    cache.atlas.edgeRangesByCity,
  );
  orchestrator.setResourcePayload(
    "edgeOriginIndexes",
    cache.atlas.terrestrialOriginIndexes,
  );
  orchestrator.setResourcePayload(
    "edgeDestIndexes",
    cache.atlas.terrestrialDestIndexes,
  );
  orchestrator.setResourcePayload(
    "edgeModeDenseIndexes",
    cache.atlas.terrestrialModeDenseIndexes,
  );
  orchestrator.setResourcePayload(
    "edgeYearBegins",
    cache.atlas.terrestrialYearBegin,
  );
  orchestrator.setResourcePayload(
    "edgeYearEnds",
    cache.atlas.terrestrialYearEnd,
  );
  orchestrator.setResourcePayload(
    "modeTerrestrialFlags",
    cache.prepared.modeTerrestrialFlags,
  );
  orchestrator.setResourcePayload("preparedData", cache.prepared);
  orchestrator.setResourcePayload("curveEdgesStatic", {
    curveEdgeCount: cache.atlas.curveEdgeCount,
  });
  orchestrator.setParameter?.(
    "maxCurves",
    Math.max(1, cache.atlas.curveEdgeCount),
  );
  orchestrator.setResourcePayload(
    "curveBaseControls",
    cache.baseControls.curveBaseControls,
  );
  orchestrator.setResourcePayload(
    "curveHeightByEdgeYear",
    cache.curveHeights.curveHeightByEdgeYear,
  );
  orchestrator.setParameter?.("firstYear", cache.prepared.yearSpan.firstYear);
  orchestrator.setParameter?.("yearCount", cache.prepared.yearSpan.yearCount);
  orchestrator.setParameter?.("modeCount", cache.speedTable.modeCount);
  orchestrator.setParameter?.("neighborLimit", cache.knnBase.neighborLimit);

  const cm = cache.countryMesh as {
    countryInputVertices?: Float32Array;
    vertexCount?: number;
  } | null;
  if (cm?.countryInputVertices) {
    orchestrator.setResourcePayload(
      "countryInputVertices",
      cm.countryInputVertices,
    );
  }
  if (typeof cm?.vertexCount === "number") {
    orchestrator.setResourcePayload("vertexCount", cm.vertexCount);
  }
}
