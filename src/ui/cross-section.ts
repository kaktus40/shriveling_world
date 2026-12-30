/**
 * @module src/ui/cross-section
 * Pure 2D vertical cross-section sampler along the great-circle arc between
 * two selected cities, computing cone slopes, intersection depth, and active
 * terrestrial arc depth for SVG visualization.
 */

import { EARTH_RADIUS_METERS } from "../compute/generators/static-city-matrices/generator.js";

export interface CrossSectionSamplePoint {
  readonly xKm: number;
  readonly coneDepthKm: number;
  readonly arcDepthKm?: number;
}

export interface CrossSection2DResult {
  readonly cityAName: string;
  readonly cityBName: string;
  readonly distanceKm: number;
  readonly maxDepthKm: number;
  readonly alphaADeg: number;
  readonly alphaBDeg: number;
  readonly activeEdgeModeName?: string;
  readonly activeEdgeColor?: string;
  readonly points: readonly CrossSectionSamplePoint[];
}

export interface CrossSection2DInput {
  readonly cityAIndex: number;
  readonly cityBIndex: number;
  readonly cityAName: string;
  readonly cityBName: string;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly alphaARad: number;
  readonly alphaBRad: number;
  readonly activeEdgeAlphaRad?: number;
  readonly activeEdgeModeName?: string;
  readonly activeEdgeColor?: string;
  readonly activeEdgeSmooth?: boolean;
  readonly samples?: number;
  readonly earthRadiusMeters?: number;
}

/**
 * Samples the 2D vertical time-space cross-section between two cities.
 */
export function computeCrossSection2D(
  input: CrossSection2DInput,
): CrossSection2DResult {
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const N = Math.max(4, input.samples ?? 48);

  const ax = input.cityNedToEcef[input.cityAIndex * 16 + 12] ?? 0;
  const ay = input.cityNedToEcef[input.cityAIndex * 16 + 13] ?? 0;
  const az = input.cityNedToEcef[input.cityAIndex * 16 + 14] ?? 0;
  const bx = input.cityNedToEcef[input.cityBIndex * 16 + 12] ?? 0;
  const by = input.cityNedToEcef[input.cityBIndex * 16 + 13] ?? 0;
  const bz = input.cityNedToEcef[input.cityBIndex * 16 + 14] ?? 0;

  const la = Math.hypot(ax, ay, az) || 1;
  const lb = Math.hypot(bx, by, bz) || 1;
  const dot = Math.max(
    -1,
    Math.min(1, (ax * bx + ay * by + az * bz) / (la * lb)),
  );
  const theta = Math.acos(dot);
  const distMeters = theta * R;
  const distanceKm = distMeters / 1000;

  const tanA = Math.tan(Math.max(0, Math.min(1.55, input.alphaARad)));
  const tanB = Math.tan(Math.max(0, Math.min(1.55, input.alphaBRad)));
  const hasEdge =
    input.activeEdgeAlphaRad !== undefined &&
    input.activeEdgeAlphaRad >= 0 &&
    Number.isFinite(input.activeEdgeAlphaRad);
  const midArcDepthMeters = hasEdge
    ? Math.min(
        R * 0.9,
        0.5 *
          R *
          theta *
          Math.tan(Math.max(0, Math.min(1.55, input.activeEdgeAlphaRad ?? 0))),
      )
    : 0;

  const points: CrossSectionSamplePoint[] = [];
  let maxDepthKm = 1;

  for (let i = 0; i <= N; i += 1) {
    const t = i / N;
    const xKm = t * distanceKm;
    const dA = t * distMeters;
    const dB = (1 - t) * distMeters;
    const depthA = Math.min(R * 0.9, dA * tanA);
    const depthB = Math.min(R * 0.9, dB * tanB);
    const coneDepthKm = Math.min(depthA, depthB) / 1000;
    if (coneDepthKm > maxDepthKm) maxDepthKm = coneDepthKm;

    let arcDepthKm: number | undefined;
    if (hasEdge) {
      const arcWeight = input.activeEdgeSmooth
        ? Math.sin(Math.PI * t)
        : 1 - Math.abs(2 * t - 1);
      arcDepthKm = (midArcDepthMeters * arcWeight) / 1000;
    }

    points.push({ xKm, coneDepthKm, arcDepthKm });
  }

  return {
    cityAName: input.cityAName,
    cityBName: input.cityBName,
    distanceKm,
    maxDepthKm,
    alphaADeg: (input.alphaARad * 180) / Math.PI,
    alphaBDeg: (input.alphaBRad * 180) / Math.PI,
    activeEdgeModeName: input.activeEdgeModeName,
    activeEdgeColor: input.activeEdgeColor,
    points,
  };
}
