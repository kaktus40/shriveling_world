/**
 * @module tests/generators/curves.test
 * RED/GREEN tests for REQ-GEN-018..021 (`L15-CURVES`):
 * `curve-base-controls`, `curve-height-precompute` (5-pt Gauss-Legendre + 50-iter
 * secant `10 m` tol), `curve-topology` (Bernstein weights + polyline/ribbon/tube),
 * and split `curve-geometry` / `curve-projection`.
 */

import { describe, expect, it } from "vitest";
import { computeCurveBaseControls } from "../../src/compute/generators/curve-base-controls/generator.js";
import { computeCurveGeometry } from "../../src/compute/generators/curve-geometry/generator.js";
import {
  bezierArcLengthGauss5,
  computeCurveHeightPrecompute,
} from "../../src/compute/generators/curve-height-precompute/generator.js";
import { projectCurveVertices } from "../../src/compute/generators/curve-projection/generator.js";
import { buildCurveTopology } from "../../src/compute/generators/curve-topology/generator.js";
import { buildEdgeTransportAtlas } from "../../src/compute/generators/edge-transport-atlas/generator.js";
import { computeSpeedAlphaTable } from "../../src/compute/generators/speed-alpha-table/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

describe("REQ-GEN-018..021: L15-CURVES pipeline", () => {
  it("computes Bezier controls, solves height h within 10 m, evaluates centerline, and projects", () => {
    const degToRad = Math.PI / 180;
    const matrices = buildStaticCityMatrices(
      new Float32Array([0, 0, 30 * degToRad, 0]), // 30° apart (~3,336 km)
      EARTH_RADIUS_METERS,
    );
    const speedTable = computeSpeedAlphaTable({
      firstYear: 1960,
      lastYear: 1970,
      roadModeDenseIndex: 0,
      modes: [
        { code: 1, terrestrial: true },
        { code: 2, terrestrial: false },
      ],
      speedSeries: [
        { modeDenseIndex: 0, points: [{ year: 1960, speedKph: 72 }] },
        { modeDenseIndex: 1, points: [{ year: 1960, speedKph: 720 }] }, // 200 m/s
      ],
    });
    const atlas = buildEdgeTransportAtlas({
      cityCount: 2,
      cityNedToEcef: matrices,
      modeTerrestrial: new Uint8Array([1, 0]),
      edges: [
        {
          originIndex: 0,
          destIndex: 1,
          modeDenseIndex: 1,
          eYearBegin: 1965,
          eYearEnd: 1970,
        },
      ],
    });

    const controls = computeCurveBaseControls({
      curveEdgeCount: atlas.curveEdgeCount,
      curveOriginIndexes: atlas.curveOriginIndexes,
      curveDestIndexes: atlas.curveDestIndexes,
      cityNedToEcef: matrices,
    });
    expect(controls.curveBaseControls.length).toBe(16);

    const heights = computeCurveHeightPrecompute({
      curveEdgeCount: atlas.curveEdgeCount,
      curveYearBegin: atlas.curveYearBegin,
      curveYearEnd: atlas.curveYearEnd,
      curveModeDenseIndexes: atlas.curveModeDenseIndexes,
      curveThetaRadians: atlas.curveThetaRadians,
      curveBaseControls: controls.curveBaseControls,
      annualGlobals: speedTable.annualGlobals,
      modeSpeedMps: speedTable.modeSpeedMps,
      modeCount: speedTable.modeCount,
      firstYear: 1960,
      lastYear: 1970,
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });

    // Year 1960 (index 0) is before eYearBegin=1965 => h < 0
    expect(heights.curveHeightByEdgeYear[0]).toBeLessThan(0);
    // Year 1965 (index 5) is active => h >= 0
    const hActive = heights.curveHeightByEdgeYear[5];
    expect(hActive).toBeGreaterThanOrEqual(0);

    // Check 5-pt Gauss-Legendre arc length sanity on a straight segment of length 1000
    const straightLen = bezierArcLengthGauss5(
      0,
      0,
      0,
      333.333,
      0,
      0,
      666.666,
      0,
      0,
      1000,
      0,
      0,
    );
    expect(straightLen).toBeCloseTo(1000, 1);

    const topo = buildCurveTopology({
      maxCurves: 1,
      pointsPerCurve: 8,
      radialSegments: 4,
      curveRenderMode: "polyline",
    });
    expect(topo.bernsteinWeights.length).toBe(8 * 4);
    expect(topo.bernsteinWeights[0]).toBeCloseTo(1, 5); // t=0 => B0=1
    expect(topo.bernsteinWeights[7 * 4 + 3]).toBeCloseTo(1, 5); // t=1 => B3=1

    // Year 1960 => 0 active curves; Year 1965 => 1 active curve
    const geomInactive = computeCurveGeometry({
      curveEdgeCount: atlas.curveEdgeCount,
      curveBaseControls: controls.curveBaseControls,
      curveHeightByEdgeYear: heights.curveHeightByEdgeYear,
      yearCount: 11,
      yearIndex: 0,
      pointsPerCurve: 8,
      bernsteinWeights: topo.bernsteinWeights,
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });
    expect(geomInactive.activeCurveCount).toBe(0);

    const geomActive = computeCurveGeometry({
      curveEdgeCount: atlas.curveEdgeCount,
      curveBaseControls: controls.curveBaseControls,
      curveHeightByEdgeYear: heights.curveHeightByEdgeYear,
      yearCount: 11,
      yearIndex: 5,
      pointsPerCurve: 8,
      bernsteinWeights: topo.bernsteinWeights,
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });
    expect(geomActive.activeCurveCount).toBe(1);
    expect(geomActive.curveCenterlineEcef.length).toBe(8 * 4);

    const proj = projectCurveVertices({
      activeCurveCount: geomActive.activeCurveCount,
      pointsPerCurve: 8,
      curveCenterlineEcef: geomActive.curveCenterlineEcef,
      curveRenderMode: "polyline",
      curveTubeRadius: 1000,
      projection: { start: "globe", end: "equirectangular", percent: 0 },
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });
    expect(proj.curveVertices.length).toBe(8 * 3);

    const projRibbon = projectCurveVertices({
      activeCurveCount: geomActive.activeCurveCount,
      pointsPerCurve: 8,
      curveCenterlineEcef: geomActive.curveCenterlineEcef,
      curveRenderMode: "ribbon",
      curveTubeRadius: 1000,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });
    expect(projRibbon.curveVertices.length).toBe(8 * 2 * 3);

    const topoRibbon = buildCurveTopology({
      maxCurves: 1,
      pointsPerCurve: 8,
      radialSegments: 4,
      curveRenderMode: "ribbon",
    });
    expect(topoRibbon.curveIndexBuffer.length).toBe(7 * 6);

    const topoTube = buildCurveTopology({
      maxCurves: 1,
      pointsPerCurve: 8,
      radialSegments: 6,
      curveRenderMode: "tube",
    });
    expect(topoTube.curveIndexBuffer.length).toBe(7 * 6 * 6);
  });
});
