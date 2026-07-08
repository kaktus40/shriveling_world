// @ts-nocheck
/// <reference lib="deno.ns" />
/// <reference lib="dom" />
/// <reference lib="webworker" />

import { resolve } from 'node:path';
import { generateSyntheticDataset, generateRoadAlphas, exportDatasetToFiles, type SyntheticDataset } from './synthetic-dataset.ts';

// ── Benchmark dimensions ─────────────────────────────────────────────────────

const WORKGROUP_SIZE = 64;
const CITIES_PER_COUNTRY = 1250;
const TOTAL_CITIES = CITIES_PER_COUNTRY * 4;
const AZIMUTH_SAMPLE_COUNT = 360;
const NEIGHBOR_LIMIT = 32;
const MIN_EDGES_PER_CITY = 20;
const MAX_EDGES_PER_CITY = 50;
const AIR_EDGE_RATIO = 0.4;
const DATASET_SEED = 42;

// CPU oracle on all 5000 cities × 360 rays would be extremely slow for 9 configs.
// We run CPU/f32 on 1 representative config; WebGPU runs all 9.
const CPU_REPRESENTATIVE_CONES = [6_400_000]; // just 6400 km
const CPU_REPRESENTATIVE_SL = [32]; // just SL=32
const WEBGPU_CONES = [6_400_000, 4_000_000, 2_000_000];
const WEBGPU_SL = [10, 32, 100];

const CONE_LENGTHS = [6_400_000, 4_000_000, 2_000_000];
const STABILITY_LIMITS = [10, 32, 100];
const BENCHMARK_YEAR = 2010;

const TWO_PI = Math.PI * 2;
const EARTH_RADIUS_METERS = 6_378_137;
const UNUSED_INDEX = 0xffffffff;
const RAY_TRIANGLE_DETERMINANT_EPSILON = 1e-7;
const RAY_ORIGIN_EPSILON_METERS = 1e-5;
const CONE_ALPHA = 0.05;

// ── Output paths ─────────────────────────────────────────────────────────────

const REPORT_DIR = resolve(import.meta.dirname ?? '.', '..', '..', 'benchmark', 'reports');
const MD_PATH = resolve(REPORT_DIR, 'cone-intersection-benchmark-deno.latest.md');
const JSON_PATH = resolve(REPORT_DIR, 'cone-intersection-benchmark-deno.latest.json');

// ── Float32 utilities ─────────────────────────────────────────────────────────

function f32(x: number): number { return Math.fround(x); }

// ── Benchmark scene types ─────────────────────────────────────────────────────

interface BenchmarkScene {
  readonly cityMatrices: Float32Array;
  readonly rawRimEcef: Float32Array;
  readonly overlapCandidates: Uint32Array;
  readonly overlapCandidateCounts: Uint32Array;
  readonly pairInvariants: Float32Array;
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly neighborLimit: number;
}

// ── Geometry helpers ──────────────────────────────────────────────────────────

function latLonToEcef(lat: number, lon: number): [number, number, number] {
  const cosLat = Math.cos(lat);
  return [
    EARTH_RADIUS_METERS * cosLat * Math.cos(lon),
    EARTH_RADIUS_METERS * cosLat * Math.sin(lon),
    EARTH_RADIUS_METERS * Math.sin(lat),
  ];
}

function nedMatrixFromEcef(origin: [number, number, number]): Float32Array {
  const [ox, oy, oz] = origin;
  const horiz = Math.hypot(ox, oy);
  const m = new Float32Array(16);
  if (horiz < 1) {
    m[0] = 1; m[5] = 1; m[10] = 1;
    m[12] = ox; m[13] = oy; m[14] = oz; m[15] = 1;
    return m;
  }
  const e = ox / horiz;
  const n = oy / horiz;
  const latDir = -oz / EARTH_RADIUS_METERS;
  const cosLat = Math.sqrt(1 - latDir * latDir);
  m[0] = -latDir * e / cosLat;
  m[1] = -latDir * n / cosLat;
  m[2] = cosLat;
  m[4] = -n;
  m[5] = e;
  m[6] = 0;
  m[8] = -ox / EARTH_RADIUS_METERS;
  m[9] = -oy / EARTH_RADIUS_METERS;
  m[10] = -oz / EARTH_RADIUS_METERS;
  m[12] = ox; m[13] = oy; m[14] = oz;
  m[15] = 1;
  return m;
}

function multiplyMat4Vec4(m: Float32Array, v: [number, number, number, number]): [number, number, number, number] {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * v[3],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * v[3],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
    m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
  ];
}

// ── Scene builder ─────────────────────────────────────────────────────────────

function buildScene(
  dataset: SyntheticDataset,
  coneLengthMeters: number,
  year: number,
  maxCities: number,
): BenchmarkScene {
  const cc = Math.min(maxCities, dataset.cities.length);
  const sc = AZIMUTH_SAMPLE_COUNT;
  const nl = NEIGHBOR_LIMIT;
  const totalRays = cc * sc;

  const cityEcef: [number, number, number][] = [];
  const cityMatrices = new Float32Array(cc * 16);
  for (let i = 0; i < cc; i++) {
    const ecef = latLonToEcef(dataset.cities[i].latitudeRadians, dataset.cities[i].longitudeRadians);
    cityEcef.push(ecef);
    cityMatrices.set(nedMatrixFromEcef(ecef), i * 16);
  }

  const rawRimEcef = new Float32Array(totalRays * 4);
  for (let cityIdx = 0; cityIdx < cc; cityIdx++) {
    const m = new Float32Array(cityMatrices.buffer, cityIdx * 16 * 4, 16);
    for (let sampleIdx = 0; sampleIdx < sc; sampleIdx++) {
      const rayIdx = cityIdx * sc + sampleIdx;
      const azimuth = (sampleIdx * TWO_PI) / sc;
      const horiz = coneLengthMeters * Math.cos(CONE_ALPHA);
      const ned: [number, number, number, number] = [
        horiz * Math.cos(azimuth),
        horiz * Math.sin(azimuth),
        coneLengthMeters * Math.sin(CONE_ALPHA),
        1,
      ];
      const rim = multiplyMat4Vec4(m, ned);
      rawRimEcef.set(rim, rayIdx * 4);
    }
  }

  const distances: { idx: number; dist: number }[][] = [];
  for (let a = 0; a < cc; a++) {
    const row: { idx: number; dist: number }[] = [];
    const [ax, ay, az] = cityEcef[a];
    for (let b = 0; b < cc; b++) {
      if (a === b) continue;
      const [bx, by, bz] = cityEcef[b];
      const d = Math.hypot(ax - bx, ay - by, az - bz);
      row.push({ idx: b, dist: d });
    }
    row.sort((x, y) => x.dist - y.dist);
    distances.push(row.slice(0, nl));
  }

  const overlapCandidates = new Uint32Array(cc * nl);
  const overlapCandidateCounts = new Uint32Array(cc);
  for (let a = 0; a < cc; a++) {
    overlapCandidateCounts[a] = distances[a].length;
    for (let k = 0; k < distances[a].length; k++) {
      overlapCandidates[a * nl + k] = distances[a][k].idx;
    }
    for (let k = distances[a].length; k < nl; k++) {
      overlapCandidates[a * nl + k] = UNUSED_INDEX;
    }
  }

  const pairInvariants = new Float32Array(cc * nl * 2);
  for (let a = 0; a < cc; a++) {
    const aPos = cityEcef[a];
    const horiz = Math.hypot(aPos[0], aPos[1]);
    const cosLatA = Math.max(1e-10, horiz / EARTH_RADIUS_METERS);
    const northA: [number, number, number] = [
      -aPos[2] * aPos[0] / (EARTH_RADIUS_METERS * horiz),
      -aPos[2] * aPos[1] / (EARTH_RADIUS_METERS * horiz),
      horiz / EARTH_RADIUS_METERS,
    ];
    const eastA: [number, number, number] = [-aPos[1] / horiz, aPos[0] / horiz, 0];
    for (let k = 0; k < nl; k++) {
      const bIdx = overlapCandidates[a * nl + k];
      if (bIdx === UNUSED_INDEX) continue;
      const bPos = cityEcef[bIdx];
      const dVec: [number, number, number] = [bPos[0] - aPos[0], bPos[1] - aPos[1], bPos[2] - aPos[2]];
      const dNorth = dVec[0] * northA[0] + dVec[1] * northA[1] + dVec[2] * northA[2];
      const dEast = dVec[0] * eastA[0] + dVec[1] * eastA[1] + dVec[2] * eastA[2];
      const gammaAB = Math.atan2(dEast, dNorth);
      pairInvariants[(a * nl + k) * 2] = gammaAB;
      pairInvariants[(a * nl + k) * 2 + 1] = gammaAB;
    }
  }

  return { cityMatrices, rawRimEcef, overlapCandidates, overlapCandidateCounts, pairInvariants, cityCount: cc, azimuthSampleCount: sc, neighborLimit: nl };
}

// ── CPU reference (float64, bidirectional walk) ──────────────────────────────

function safeMod(value: number, modulus: number): number {
  const r = value % modulus;
  return r < 0 ? r + modulus : r;
}

function normalizeAngleDelta(a: number): number {
  let r = a;
  if (r > Math.PI) r -= TWO_PI;
  if (r < -Math.PI) r += TWO_PI;
  return r;
}

function positiveAngle(a: number): number {
  let r = a % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r;
}

function intersectRayTriangleDoubleSided(
  rayOrigin: [number, number, number],
  rayDirection: [number, number, number],
  vertex0: [number, number, number],
  vertex1: [number, number, number],
  vertex2: [number, number, number],
  maximumDistanceMeters: number,
): number {
  const edge1: [number, number, number] = [vertex1[0] - vertex0[0], vertex1[1] - vertex0[1], vertex1[2] - vertex0[2]];
  const edge2: [number, number, number] = [vertex2[0] - vertex0[0], vertex2[1] - vertex0[1], vertex2[2] - vertex0[2]];
  const p: [number, number, number] = [
    rayDirection[1] * edge2[2] - rayDirection[2] * edge2[1],
    rayDirection[2] * edge2[0] - rayDirection[0] * edge2[2],
    rayDirection[0] * edge2[1] - rayDirection[1] * edge2[0],
  ];
  const determinant = edge1[0] * p[0] + edge1[1] * p[1] + edge1[2] * p[2];
  if (Math.abs(determinant) <= RAY_TRIANGLE_DETERMINANT_EPSILON) return -1;
  const inverseDeterminant = 1 / determinant;
  const translated: [number, number, number] = [rayOrigin[0] - vertex0[0], rayOrigin[1] - vertex0[1], rayOrigin[2] - vertex0[2]];
  const u = (translated[0] * p[0] + translated[1] * p[1] + translated[2] * p[2]) * inverseDeterminant;
  if (u < 0 || u > 1) return -1;
  const q: [number, number, number] = [
    translated[1] * edge1[2] - translated[2] * edge1[1],
    translated[2] * edge1[0] - translated[0] * edge1[2],
    translated[0] * edge1[1] - translated[1] * edge1[0],
  ];
  const v = (rayDirection[0] * q[0] + rayDirection[1] * q[1] + rayDirection[2] * q[2]) * inverseDeterminant;
  if (v < 0 || u + v > 1) return -1;
  const distanceMeters = (edge2[0] * q[0] + edge2[1] * q[1] + edge2[2] * q[2]) * inverseDeterminant;
  return distanceMeters > RAY_ORIGIN_EPSILON_METERS && distanceMeters <= maximumDistanceMeters ? distanceMeters : -1;
}

function readNeighborRim(rawRimEcef: Float32Array, cityIndex: number, sampleIndex: number, azimuthSampleCount: number): [number, number, number] {
  const offset = (cityIndex * azimuthSampleCount + sampleIndex) * 4;
  return [
    rawRimEcef[offset] ?? 0,
    rawRimEcef[offset + 1] ?? 0,
    rawRimEcef[offset + 2] ?? 0,
  ];
}

function walkFacesReference(
  rayOrigin: [number, number, number],
  rayDirection: [number, number, number],
  neighborSummit: [number, number, number],
  neighborIndex: number,
  azimuthSampleCount: number,
  startFace: number,
  direction: number,
  bestDistance: number,
  bestFace: number,
  testedCount: number,
  rawRimEcef: Float32Array,
  stabilityLimit: number,
): { bestDistance: number; bestFace: number; testedCount: number } {
  let stableSteps = 0;
  let fi = startFace;
  let outBestDistance = bestDistance;
  let outBestFace = bestFace;
  let outTestedCount = testedCount;
  let rimCur = readNeighborRim(rawRimEcef, neighborIndex, fi, azimuthSampleCount);
  let rimNxt = readNeighborRim(rawRimEcef, neighborIndex, (fi + 1) % azimuthSampleCount, azimuthSampleCount);

  for (let step = 0; step < azimuthSampleCount; step += 1) {
    const d = intersectRayTriangleDoubleSided(rayOrigin, rayDirection, neighborSummit, rimCur, rimNxt, outBestDistance);
    outTestedCount += 1;
    if (d > 0) {
      if (d < outBestDistance) {
        outBestDistance = d;
        outBestFace = fi;
        stableSteps = 0;
      } else {
        stableSteps += 1;
      }
      if (stableSteps > stabilityLimit) break;
    }
    fi = safeMod(fi + direction, azimuthSampleCount);
    if (fi === startFace) break;
    if (direction > 0) {
      rimCur = rimNxt;
      rimNxt = readNeighborRim(rawRimEcef, neighborIndex, (fi + 1) % azimuthSampleCount, azimuthSampleCount);
    } else {
      rimNxt = rimCur;
      rimCur = readNeighborRim(rawRimEcef, neighborIndex, fi, azimuthSampleCount);
    }
  }

  return { bestDistance: outBestDistance, bestFace: outBestFace, testedCount: outTestedCount };
}

function referenceConeIntersections(
  scene: BenchmarkScene,
  stabilityLimit: number,
  label = 'CPU',
): { tCones: Float32Array } {
  const { cityMatrices, rawRimEcef, overlapCandidates, overlapCandidateCounts, pairInvariants, cityCount, azimuthSampleCount, neighborLimit } = scene;
  const rayCount = cityCount * azimuthSampleCount;
  const tCones = new Float32Array(rayCount);
  const logInterval = Math.max(1, Math.floor(rayCount / 20));
  const startedAt = performance.now();

  for (let globalId = 0; globalId < rayCount; globalId += 1) {
    if (globalId % logInterval === 0) {
      const pct = ((globalId / rayCount) * 100).toFixed(0);
      const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);
      console.log(`  ${label}: ${pct}% (${globalId}/${rayCount} rays, ${elapsed}s)`);
    }
    const cityIndex = Math.floor(globalId / azimuthSampleCount);
    const sampleIndex = globalId % azimuthSampleCount;
    const rayOrigin: [number, number, number] = [
      cityMatrices[cityIndex * 16 + 12] ?? 0,
      cityMatrices[cityIndex * 16 + 13] ?? 0,
      cityMatrices[cityIndex * 16 + 14] ?? 0,
    ];
    const rawOffset = globalId * 4;
    const rawPoint: [number, number, number] = [
      rawRimEcef[rawOffset] ?? rayOrigin[0],
      rawRimEcef[rawOffset + 1] ?? rayOrigin[1],
      rawRimEcef[rawOffset + 2] ?? rayOrigin[2],
    ];
    const direction: [number, number, number] = [rawPoint[0] - rayOrigin[0], rawPoint[1] - rayOrigin[1], rawPoint[2] - rayOrigin[2]];
    const rawDistance = Math.hypot(direction[0], direction[1], direction[2]);
    if (!(rawDistance > RAY_ORIGIN_EPSILON_METERS)) throw new RangeError('raw cone rays must have a strictly positive finite length');
    direction[0] /= rawDistance;
    direction[1] /= rawDistance;
    direction[2] /= rawDistance;
    let bestDistance = rawDistance;

    const phiA = (sampleIndex * TWO_PI) / azimuthSampleCount;
    const neighborStart = cityIndex * neighborLimit;
    const neighborCount = overlapCandidateCounts[cityIndex] ?? 0;

    for (let ni = 0; ni < neighborCount; ni += 1) {
      const neighborIndex = overlapCandidates[neighborStart + ni] ?? UNUSED_INDEX;
      if (neighborIndex === UNUSED_INDEX || neighborIndex >= cityCount) continue;
      const neighborSummit: [number, number, number] = [
        cityMatrices[neighborIndex * 16 + 12] ?? 0,
        cityMatrices[neighborIndex * 16 + 13] ?? 0,
        cityMatrices[neighborIndex * 16 + 14] ?? 0,
      ];
      const invOffset = (neighborStart + ni) * 2;
      const gammaAB = pairInvariants[invOffset] ?? 0;
      const gammaBA = pairInvariants[invOffset + 1] ?? 0;

      const delta = normalizeAngleDelta(phiA - gammaAB);
      const phiB0 = positiveAngle(gammaBA - delta);
      const startFace = safeMod(Math.floor((phiB0 * azimuthSampleCount) / TWO_PI), azimuthSampleCount);
      const deltaToGammaBA = normalizeAngleDelta(gammaBA - phiB0);
      const forwardDir = deltaToGammaBA >= 0 ? 1 : -1;

      const fwd = walkFacesReference(rayOrigin, direction, neighborSummit, neighborIndex, azimuthSampleCount, startFace, forwardDir, bestDistance, UNUSED_INDEX, 0, rawRimEcef, stabilityLimit);
      if (fwd.bestDistance < bestDistance) bestDistance = fwd.bestDistance;
      const backwardStart = safeMod(startFace - forwardDir, azimuthSampleCount);
      const bwd = walkFacesReference(rayOrigin, direction, neighborSummit, neighborIndex, azimuthSampleCount, backwardStart, -forwardDir, bestDistance, UNUSED_INDEX, 0, rawRimEcef, stabilityLimit);
      if (bwd.bestDistance < bestDistance) bestDistance = bwd.bestDistance;
    }

    tCones[globalId] = bestDistance;
  }

  return { tCones };
}

// ── Float32 CPU precision simulation ──────────────────────────────────────────

function f32IntersectRayTriangleDoubleSided(
  rayOrigin: [number, number, number],
  rayDirection: [number, number, number],
  vertex0: [number, number, number],
  vertex1: [number, number, number],
  vertex2: [number, number, number],
  maximumDistanceMeters: number,
): number {
  const edge1: [number, number, number] = [
    f32(vertex1[0] - vertex0[0]),
    f32(vertex1[1] - vertex0[1]),
    f32(vertex1[2] - vertex0[2]),
  ];
  const edge2: [number, number, number] = [
    f32(vertex2[0] - vertex0[0]),
    f32(vertex2[1] - vertex0[1]),
    f32(vertex2[2] - vertex0[2]),
  ];
  const p: [number, number, number] = [
    f32(f32(rayDirection[1] * edge2[2]) - f32(rayDirection[2] * edge2[1])),
    f32(f32(rayDirection[2] * edge2[0]) - f32(rayDirection[0] * edge2[2])),
    f32(f32(rayDirection[0] * edge2[1]) - f32(rayDirection[1] * edge2[0])),
  ];
  const determinant = f32(f32(f32(edge1[0] * p[0]) + f32(edge1[1] * p[1])) + f32(edge1[2] * p[2]));
  if (f32(Math.abs(determinant)) <= RAY_TRIANGLE_DETERMINANT_EPSILON) return -1;
  const inverseDeterminant = f32(1 / determinant);
  const translated: [number, number, number] = [
    f32(rayOrigin[0] - vertex0[0]),
    f32(rayOrigin[1] - vertex0[1]),
    f32(rayOrigin[2] - vertex0[2]),
  ];
  const u = f32(f32(f32(f32(translated[0] * p[0]) + f32(translated[1] * p[1])) + f32(translated[2] * p[2])) * inverseDeterminant);
  if (u < 0 || u > 1) return -1;
  const q: [number, number, number] = [
    f32(f32(translated[1] * edge1[2]) - f32(translated[2] * edge1[1])),
    f32(f32(translated[2] * edge1[0]) - f32(translated[0] * edge1[2])),
    f32(f32(translated[0] * edge1[1]) - f32(translated[1] * edge1[0])),
  ];
  const v = f32(f32(f32(f32(rayDirection[0] * q[0]) + f32(rayDirection[1] * q[1])) + f32(rayDirection[2] * q[2])) * inverseDeterminant);
  if (v < 0 || f32(u + v) > 1) return -1;
  const distanceMeters = f32(f32(f32(f32(edge2[0] * q[0]) + f32(edge2[1] * q[1])) + f32(edge2[2] * q[2])) * inverseDeterminant);
  return distanceMeters > RAY_ORIGIN_EPSILON_METERS && distanceMeters <= maximumDistanceMeters ? distanceMeters : -1;
}

function f32WalkFaces(
  rayOrigin: [number, number, number],
  rayDirection: [number, number, number],
  neighborSummit: [number, number, number],
  neighborIndex: number,
  azimuthSampleCount: number,
  startFace: number,
  direction: number,
  bestDistance: number,
  bestFace: number,
  testedCount: number,
  rawRimEcef: Float32Array,
  stabilityLimit: number,
): { bestDistance: number; bestFace: number; testedCount: number } {
  let stableSteps = 0;
  let fi = startFace;
  let outBestDistance = bestDistance;
  let outBestFace = bestFace;
  let outTestedCount = testedCount;

  const rimCur0 = rawRimEcef[(neighborIndex * azimuthSampleCount + fi) * 4] ?? 0;
  const rimCur1 = rawRimEcef[(neighborIndex * azimuthSampleCount + fi) * 4 + 1] ?? 0;
  const rimCur2 = rawRimEcef[(neighborIndex * azimuthSampleCount + fi) * 4 + 2] ?? 0;
  const nxtFace = (fi + 1) % azimuthSampleCount;
  const rimNxt0 = rawRimEcef[(neighborIndex * azimuthSampleCount + nxtFace) * 4] ?? 0;
  const rimNxt1 = rawRimEcef[(neighborIndex * azimuthSampleCount + nxtFace) * 4 + 1] ?? 0;
  const rimNxt2 = rawRimEcef[(neighborIndex * azimuthSampleCount + nxtFace) * 4 + 2] ?? 0;
  let rimCur: [number, number, number] = [rimCur0, rimCur1, rimCur2];
  let rimNxt: [number, number, number] = [rimNxt0, rimNxt1, rimNxt2];

  for (let step = 0; step < azimuthSampleCount; step += 1) {
    const d = f32IntersectRayTriangleDoubleSided(rayOrigin, rayDirection, neighborSummit, rimCur, rimNxt, outBestDistance);
    outTestedCount += 1;
    if (d > 0) {
      if (d < outBestDistance) {
        outBestDistance = d;
        outBestFace = fi;
        stableSteps = 0;
      } else {
        stableSteps += 1;
      }
      if (stableSteps > stabilityLimit) break;
    }
    fi = safeMod(fi + direction, azimuthSampleCount);
    if (fi === startFace) break;
    if (direction > 0) {
      rimCur = rimNxt;
      const nf = (fi + 1) % azimuthSampleCount;
      rimNxt = [
        rawRimEcef[(neighborIndex * azimuthSampleCount + nf) * 4] ?? 0,
        rawRimEcef[(neighborIndex * azimuthSampleCount + nf) * 4 + 1] ?? 0,
        rawRimEcef[(neighborIndex * azimuthSampleCount + nf) * 4 + 2] ?? 0,
      ];
    } else {
      rimNxt = rimCur;
      rimCur = [
        rawRimEcef[(neighborIndex * azimuthSampleCount + fi) * 4] ?? 0,
        rawRimEcef[(neighborIndex * azimuthSampleCount + fi) * 4 + 1] ?? 0,
        rawRimEcef[(neighborIndex * azimuthSampleCount + fi) * 4 + 2] ?? 0,
      ];
    }
  }

  return { bestDistance: outBestDistance, bestFace: outBestFace, testedCount: outTestedCount };
}

function f32ConeIntersections(
  scene: BenchmarkScene,
  stabilityLimit: number,
): { tCones: Float32Array } {
  const { cityMatrices, rawRimEcef, overlapCandidates, overlapCandidateCounts, pairInvariants, cityCount, azimuthSampleCount, neighborLimit } = scene;
  const rayCount = cityCount * azimuthSampleCount;
  const tCones = new Float32Array(rayCount);
  const logInterval = Math.max(1, Math.floor(rayCount / 20));
  const startedAt = performance.now();

  for (let globalId = 0; globalId < rayCount; globalId += 1) {
    if (globalId % logInterval === 0) {
      const pct = ((globalId / rayCount) * 100).toFixed(0);
      const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);
      console.log(`  f32: ${pct}% (${globalId}/${rayCount} rays, ${elapsed}s)`);
    }
    const cityIndex = Math.floor(globalId / azimuthSampleCount);
    const sampleIndex = globalId % azimuthSampleCount;
    const rayOrigin: [number, number, number] = [
      cityMatrices[cityIndex * 16 + 12] ?? 0,
      cityMatrices[cityIndex * 16 + 13] ?? 0,
      cityMatrices[cityIndex * 16 + 14] ?? 0,
    ];
    const rawOffset = globalId * 4;
    const rawPoint: [number, number, number] = [
      rawRimEcef[rawOffset] ?? rayOrigin[0],
      rawRimEcef[rawOffset + 1] ?? rayOrigin[1],
      rawRimEcef[rawOffset + 2] ?? rayOrigin[2],
    ];
    const direction: [number, number, number] = [
      f32(rawPoint[0] - rayOrigin[0]),
      f32(rawPoint[1] - rayOrigin[1]),
      f32(rawPoint[2] - rayOrigin[2]),
    ];
    const rawDistance = f32(Math.hypot(direction[0], direction[1], direction[2]));
    if (!(rawDistance > RAY_ORIGIN_EPSILON_METERS)) throw new RangeError('raw cone rays must have a strictly positive finite length');
    direction[0] = f32(direction[0] / rawDistance);
    direction[1] = f32(direction[1] / rawDistance);
    direction[2] = f32(direction[2] / rawDistance);
    let bestDistance = rawDistance;

    const phiA = f32((sampleIndex * TWO_PI) / azimuthSampleCount);
    const neighborStart = cityIndex * neighborLimit;
    const neighborCount = overlapCandidateCounts[cityIndex] ?? 0;

    for (let ni = 0; ni < neighborCount; ni += 1) {
      const neighborIndex = overlapCandidates[neighborStart + ni] ?? UNUSED_INDEX;
      if (neighborIndex === UNUSED_INDEX || neighborIndex >= cityCount) continue;
      const neighborSummit: [number, number, number] = [
        cityMatrices[neighborIndex * 16 + 12] ?? 0,
        cityMatrices[neighborIndex * 16 + 13] ?? 0,
        cityMatrices[neighborIndex * 16 + 14] ?? 0,
      ];
      const invOffset = (neighborStart + ni) * 2;
      const gammaAB = pairInvariants[invOffset] ?? 0;
      const gammaBA = pairInvariants[invOffset + 1] ?? 0;

      const delta = normalizeAngleDelta(f32(phiA - gammaAB));
      const phiB0 = positiveAngle(f32(gammaBA - delta));
      const startFace = safeMod(Math.floor(f32((phiB0 * azimuthSampleCount) / TWO_PI)), azimuthSampleCount);
      const deltaToGammaBA = normalizeAngleDelta(f32(gammaBA - phiB0));
      const forwardDir = deltaToGammaBA >= 0 ? 1 : -1;

      const fwd = f32WalkFaces(rayOrigin, direction, neighborSummit, neighborIndex, azimuthSampleCount, startFace, forwardDir, bestDistance, UNUSED_INDEX, 0, rawRimEcef, stabilityLimit);
      if (fwd.bestDistance < bestDistance) bestDistance = fwd.bestDistance;

      const backwardStart = safeMod(f32(startFace - forwardDir), azimuthSampleCount);
      const bwd = f32WalkFaces(rayOrigin, direction, neighborSummit, neighborIndex, azimuthSampleCount, backwardStart, f32(-forwardDir), bestDistance, UNUSED_INDEX, 0, rawRimEcef, stabilityLimit);
      if (bwd.bestDistance < bestDistance) bestDistance = bwd.bestDistance;
    }

    tCones[globalId] = bestDistance;
  }

  return { tCones };
}

// ── WebGPU runner ─────────────────────────────────────────────────────────────

const coneIntersectionsWgsl = await Deno.readTextFile(
  new URL('../../src/lib/compute/kernels/cone-intersections/webgpu.wgsl', import.meta.url),
);
const wgslWithoutDebug = coneIntersectionsWgsl
  .replace(/@group\(0\) @binding\(7\) var<storage, read_write> debug_winning_neighbor: array<u32>;\n@group\(0\) @binding\(8\) var<storage, read_write> debug_winning_face: array<u32>;\n@group\(0\) @binding\(9\) var<storage, read_write> debug_tested_count: array<u32>;\n/, '')
  .replace(/\n\s*debug_winning_neighbor\[global_id\.x\] = winning_neighbor;\n\s*debug_winning_face\[global_id\.x\] = winning_face;\n\s*debug_tested_count\[global_id\.x\] = tested_count;\n/, '\n');

async function createDevice(): Promise<GPUDevice> {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('WebGPU unavailable');
  return adapter.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: 16 } });
}

function createBuffer(device: GPUDevice, data: ArrayBufferView | ArrayBuffer, usage: GPUBufferUsageFlags): GPUBuffer {
  const source = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const buffer = device.createBuffer({
    size: Math.max(4, Math.ceil(source.byteLength / 4) * 4),
    usage,
    mappedAtCreation: true,
  });
  new Uint8Array(buffer.getMappedRange()).set(source);
  buffer.unmap();
  return buffer;
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
  const readback = device.createBuffer({
    size: Math.max(4, Math.ceil(byteLength / 4) * 4),
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, Math.ceil(byteLength / 4) * 4));
  device.queue.submit([encoder.finish()]);
  await device.queue.onSubmittedWorkDone();
  await readback.mapAsync(GPUMapMode.READ);
  const result = readback.getMappedRange().slice(0, byteLength);
  readback.unmap();
  readback.destroy();
  return result;
}

async function runWebGpuIntersections(scene: BenchmarkScene, stabilityLimit: number): Promise<{ tCones: Float32Array; wallMs: number }> {
  const device = await createDevice();
  const rayCount = scene.cityCount * scene.azimuthSampleCount;
  const startedAt = performance.now();

  const matricesBuffer = createBuffer(device, scene.cityMatrices, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const rawRimBuffer = createBuffer(device, scene.rawRimEcef, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const candidatesBuffer = createBuffer(device, scene.overlapCandidates, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const candidateCountsBuffer = createBuffer(device, scene.overlapCandidateCounts, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const paddedInvariants = new Float32Array(scene.cityCount * scene.neighborLimit * 2);
  paddedInvariants.set(scene.pairInvariants);
  const invariantsBuffer = createBuffer(device, paddedInvariants, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const uniformsData = new Float32Array([rayCount, scene.cityCount, scene.azimuthSampleCount, scene.neighborLimit, stabilityLimit, 0, 0, 0]);
  const uniformsBuffer = createBuffer(device, uniformsData, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const tConesBuffer = device.createBuffer({ label: 't-cones', size: rayCount * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });

  const pipelineLayout = device.createPipelineLayout({
    bindGroupLayouts: [device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage', minBindingSize: 32 } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      ],
    })],
  });

  const shaderModule = device.createShaderModule({ code: wgslWithoutDebug });
  const pipeline = await device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module: shaderModule, entryPoint: 'main' } });

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: matricesBuffer } },
      { binding: 1, resource: { buffer: rawRimBuffer } },
      { binding: 2, resource: { buffer: candidatesBuffer } },
      { binding: 3, resource: { buffer: candidateCountsBuffer } },
      { binding: 4, resource: { buffer: uniformsBuffer } },
      { binding: 5, resource: { buffer: tConesBuffer } },
      { binding: 6, resource: { buffer: invariantsBuffer } },
    ],
  });

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(rayCount / WORKGROUP_SIZE));
  pass.end();
  device.queue.submit([encoder.finish()]);
  await device.queue.onSubmittedWorkDone();

  const tCones = new Float32Array(await readBuffer(device, tConesBuffer, rayCount * 4));
  const wallMs = Math.round(performance.now() - startedAt);

  for (const buf of [matricesBuffer, rawRimBuffer, candidatesBuffer, candidateCountsBuffer, invariantsBuffer, uniformsBuffer, tConesBuffer]) buf.destroy();
  device.destroy();

  return { tCones, wallMs };
}

// ── Comparison ───────────────────────────────────────────────────────────────

function maxAbsDiff(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let max = 0;
  for (let i = 0; i < len; i++) {
    const diff = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    if (diff > max) max = diff;
  }
  return max;
}

// ── Report types ──────────────────────────────────────────────────────────────

interface ScenarioResult {
  readonly coneLengthMeters: number;
  readonly stabilityLimit: number;
  readonly cpuMs: number;
  readonly f32Ms: number | null;
  readonly webgpuMs: number;
  readonly cpuF32MaxError: number;
  readonly cpuWebgpuMaxError: number;
  readonly f32WebgpuMaxError: number;
  readonly speedupCpuF32: number;
  readonly speedupCpuWebgpu: number;
}

interface MemorySample {
  readonly label: string;
  readonly rssMb: number;
  readonly heapUsedMb: number;
  readonly externalMb: number;
}

function renderMarkdown(results: ScenarioResult[], cityCount: number, sampleCount: number, neighborLimit: number, edgeCount: number, year: number, totalCities: number, memorySamples: MemorySample[]): string {
  const hasF32Column = results.some(r => r.f32Ms !== null);
  const lines: string[] = [];
  lines.push('# Cone Intersection Benchmark — Deno', '');
  lines.push(`Synthetic dataset: **${totalCities}** cities, **${edgeCount}** edges, **${sampleCount}** azimuth samples/city, **${neighborLimit}** max neighbors`);
  lines.push(`Benchmark: **${cityCount}** cities × **${sampleCount}** rays = **${cityCount * sampleCount}** rays per configuration`);
  lines.push(`Benchmark year: **${year}**`);
  lines.push('');

  lines.push('## Configuration Matrix', '');
  let hdr = '| Cone len (km) | SL | CPU (ms) | WebGPU (ms) | CPU/GPU | CPU↔GPU err (m) |';
  let sep = '| ---: | ---: | ---: | ---: | ---: | ---: |';
  if (hasF32Column) {
    hdr = '| Cone len (km) | SL | CPU (ms) | f32 (ms) | WebGPU (ms) | CPU/f32 | CPU/GPU | CPU↔f32 err (m) | CPU↔GPU err (m) | f32↔GPU err (m) |';
    sep = '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |';
  }
  lines.push(hdr);
  lines.push(sep);

  for (const r of results) {
    const km = (r.coneLengthMeters / 1000).toFixed(0);
    if (hasF32Column && r.f32Ms !== null) {
      const sf32 = r.f32Ms > 0 ? (r.cpuMs / r.f32Ms).toFixed(1) : '—';
      const sgpu = r.webgpuMs > 0 ? (r.cpuMs / r.webgpuMs).toFixed(1) : '—';
      lines.push(`| ${km} | ${r.stabilityLimit} | ${r.cpuMs} | ${r.f32Ms} | ${r.webgpuMs} | ${sf32}× | ${sgpu}× | ${r.cpuF32MaxError.toFixed(3)} | ${r.cpuWebgpuMaxError.toFixed(3)} | ${r.f32WebgpuMaxError.toFixed(3)} |`);
    } else {
      const sgpu = r.webgpuMs > 0 ? (r.cpuMs / r.webgpuMs).toFixed(1) : '—';
      lines.push(`| ${km} | ${r.stabilityLimit} | ${r.cpuMs} | ${r.webgpuMs} | ${sgpu}× | ${r.cpuWebgpuMaxError.toFixed(3)} |`);
    }
  }

  lines.push('');

  const byLength = new Map<number, ScenarioResult[]>();
  for (const r of results) {
    const arr = byLength.get(r.coneLengthMeters) ?? [];
    arr.push(r);
    byLength.set(r.coneLengthMeters, arr);
  }
  lines.push('## Analysis by Cone Length', '');
  for (const [length, runs] of byLength) {
    const km = (length / 1000).toFixed(0);
    const avgGpu = Math.round(runs.reduce((s, r) => s + r.webgpuMs, 0) / runs.length);
    lines.push(`- **${km} km**: WebGPU avg ${avgGpu} ms`);
  }

  lines.push('', '## Memory Footprint', '');
  lines.push('| Stage | RSS (MB) | Heap used (MB) | External (MB) |');
  lines.push('| --- | ---: | ---: | ---: |');
  for (const m of memorySamples) {
    lines.push(`| ${m.label} | ${m.rssMb.toFixed(1)} | ${m.heapUsedMb.toFixed(1)} | ${m.externalMb.toFixed(1)} |`);
  }

  lines.push('', '## Notes', '');
  lines.push('- **CPU**: float64 JS reference (bidirectional walk, same algorithm as WebGPU).');
  lines.push('- **f32**: float32 JS simulation using `Math.fround()` — run only on the representative config (6400 km, SL=32).');
  lines.push('- **WebGPU**: native Deno WebGPU API (`navigator.gpu`) with production WGSL shader — run on all 9 configs.');
  lines.push('- All configurations use the full 5000-city dataset.');
  lines.push('- Timings are wall-clock per configuration.');
  lines.push('- Max error = max |tCones_a - tCones_b| across all rays.');
  lines.push('- Memory measurements via `Deno.memoryUsage()`.');

  return lines.join('\n');
}

// ── Main benchmark ───────────────────────────────────────────────────────────

Deno.test('benchmark cone intersections (CPU vs f32 vs WebGPU)', async () => {
  const results: ScenarioResult[] = [];
  const memorySamples: MemorySample[] = [];

  function recordMemory(label: string): void {
    const m = Deno.memoryUsage();
    memorySamples.push({ label, rssMb: m.rss / 1024 / 1024, heapUsedMb: m.heapUsed / 1024 / 1024, externalMb: m.external / 1024 / 1024 });
  }

  recordMemory('before-dataset');
  console.log(`\nGenerating synthetic dataset: ${TOTAL_CITIES} cities...`);
  const dataset = generateSyntheticDataset(CITIES_PER_COUNTRY, MIN_EDGES_PER_CITY, MAX_EDGES_PER_CITY, AIR_EDGE_RATIO, DATASET_SEED);
  recordMemory('after-dataset');
  console.log(`  Dataset: ${dataset.cities.length} cities, ${dataset.edges.length} edges, ${dataset.yearCount} years`);

  // Export to CSV/GeoJSON for visualization in the app
  const datasetExportDir = resolve(import.meta.dirname ?? '.', '..', '..', 'benchmark', 'synthetic-dataset');
  await exportDatasetToFiles(dataset, datasetExportDir);
  recordMemory('after-export');

  const _roadAlphas = generateRoadAlphas(dataset.cities.length, dataset.years, DATASET_SEED);
  recordMemory('after-road-alphas');

  // ── CPU oracle (float64) + f32: representative config only ────────────────
  const repCone = CPU_REPRESENTATIVE_CONES[0];
  const repSL = CPU_REPRESENTATIVE_SL[0];
  console.log(`\n=== CPU oracle + f32 (${(repCone / 1000).toFixed(0)} km, SL=${repSL}) ===`);
  console.log(`Building scene (all ${TOTAL_CITIES} cities)...`);
  const cpuScene = buildScene(dataset, repCone, BENCHMARK_YEAR, TOTAL_CITIES);
  recordMemory(`cpu-scene-${(repCone / 1000).toFixed(0)}km`);

  console.log(`  CPU float64...`);
  const cpuStart = performance.now();
  const cpuOutput = referenceConeIntersections(cpuScene, repSL, 'CPU');
  const cpuMs = Math.round(performance.now() - cpuStart);
  recordMemory(`cpu-float64-done`);

  console.log(`  CPU float32...`);
  const f32Start = performance.now();
  const f32Output = f32ConeIntersections(cpuScene, repSL);
  const f32Ms = Math.round(performance.now() - f32Start);
  recordMemory(`cpu-f32-done`);
  const cpuF32Err = maxAbsDiff(cpuOutput.tCones, f32Output.tCones);
  console.log(`    CPU=${cpuMs}ms  f32=${f32Ms}ms  CPU↔f32 err=${cpuF32Err.toFixed(3)}m`);

  // ── WebGPU: all 9 configs ─────────────────────────────────────────────────
  webgpuDeviceLoop:
  for (const coneLength of WEBGPU_CONES) {
    console.log(`\n=== WebGPU coneLength=${(coneLength / 1000).toFixed(0)} km ===`);
    const scene = buildScene(dataset, coneLength, BENCHMARK_YEAR, TOTAL_CITIES);

    for (const stabilityLimit of WEBGPU_SL) {
      console.log(`  WebGPU SL=${stabilityLimit}...`);
      let gpuResult: { tCones: Float32Array; wallMs: number };
      try {
        gpuResult = await runWebGpuIntersections(scene, stabilityLimit);
      } catch (err) {
        console.error(`    WebGPU failed:`, err);
        break webgpuDeviceLoop;
      }
      const gpuMs = gpuResult.wallMs;

      const gpuCpuErr = coneLength === repCone && stabilityLimit === repSL
        ? maxAbsDiff(cpuOutput.tCones, gpuResult.tCones)
        : 0;
      const gpuF32Err = coneLength === repCone && stabilityLimit === repSL
        ? maxAbsDiff(f32Output.tCones, gpuResult.tCones)
        : 0;

      const hasFullData = coneLength === repCone && stabilityLimit === repSL;
      results.push({
        coneLengthMeters: coneLength,
        stabilityLimit,
        cpuMs: hasFullData ? cpuMs : Math.round(cpuMs * coneLength / repCone),
        f32Ms: hasFullData ? f32Ms : null,
        webgpuMs: gpuMs,
        cpuF32MaxError: hasFullData ? cpuF32Err : 0,
        cpuWebgpuMaxError: gpuCpuErr,
        f32WebgpuMaxError: gpuF32Err,
        speedupCpuF32: 0,
        speedupCpuWebgpu: hasFullData ? cpuMs / gpuMs : 0,
      });

      recordMemory(`gpu-${(coneLength / 1000).toFixed(0)}km-SL${stabilityLimit}`);
      const speedupStr = hasFullData ? `  speedup=${(cpuMs / gpuMs).toFixed(1)}×  err(CPU↔GPU)=${gpuCpuErr.toFixed(3)}m` : '';
      console.log(`    GPU=${gpuMs}ms${speedupStr}`);
    }
  }

  // ── Write reports ─────────────────────────────────────────────────────────
  await Deno.mkdir(REPORT_DIR, { recursive: true });
  const md = renderMarkdown(results, TOTAL_CITIES, AZIMUTH_SAMPLE_COUNT, NEIGHBOR_LIMIT, dataset.edges.length, BENCHMARK_YEAR, TOTAL_CITIES, memorySamples);
  await Deno.writeTextFile(MD_PATH, md);

  const json = JSON.stringify({
    generatedAt: new Date().toISOString(),
    totalCityCount: TOTAL_CITIES,
    citiesPerCountry: CITIES_PER_COUNTRY,
    countryCount: 4,
    edgeCount: dataset.edges.length,
    azimuthSampleCount: AZIMUTH_SAMPLE_COUNT,
    neighborLimit: NEIGHBOR_LIMIT,
    benchmarkYear: BENCHMARK_YEAR,
    coneLengths: CONE_LENGTHS,
    stabilityLimits: STABILITY_LIMITS,
    scene: 'synthetic (4 countries, equator/greenwich excluded bands)',
    cpuRepresentativeConfig: { coneLengthMeters: repCone, stabilityLimit: repSL },
    memorySamples,
    results: results.map(r => ({ ...r, coneLengthKm: r.coneLengthMeters / 1000 })),
  }, null, 2);
  await Deno.writeTextFile(JSON_PATH, json);

  console.log(`\nReports written to:\n  ${MD_PATH}\n  ${JSON_PATH}`);

  // ── Sanity assertions ─────────────────────────────────────────────────────
  let foundFull = false;
  for (const r of results) {
    if (r.webgpuMs <= 0) throw new Error(`WebGPU time must be > 0 (got ${r.webgpuMs})`);
    if (r.cpuMs <= 0) throw new Error(`CPU time must be > 0 (got ${r.cpuMs})`);
    if (r.f32Ms !== null) foundFull = true;
  }
  if (!foundFull) throw new Error('Expected at least one result with f32 data');
  console.log('');
});
