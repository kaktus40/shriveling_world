/**
 * @module src/ui/viewport-queries
 * Pure query, label-overlay drawing, and 2D cross-section helpers extracted
 * from `viewport-runtime.ts`.
 */

import type { PreparedDataset } from "../core/data/preparation.js";
import {
  type CrossSection2DResult,
  computeCrossSection2D,
} from "./cross-section.js";
import {
  type ConeShapeMode,
  getDefaultModeColor,
  type ModeCurveShape,
  type ProjectionKind,
} from "./shell-state.js";

/** Per-mode speed and slope summary for the active year. */
export interface YearAngleModeSpeed {
  readonly code: number;
  readonly name: string;
  readonly terrestrial: boolean;
  readonly isRoad: boolean;
  readonly active: boolean;
  readonly speedKph: number | null;
  readonly alphaDeg: number | null;
}

/** Annual global speed and slope metrics returned to the UI. */
export interface YearAngleMetrics {
  readonly year: number;
  readonly roadAlphaRadians: number;
  readonly vMaxKph: number;
  readonly vRoadKph: number;
  readonly modeSpeeds: readonly YearAngleModeSpeed[];
}

/** Computes annual global speed/alpha metrics for `year`. */
export function computeYearAngleMetrics(
  prepared: PreparedDataset,
  speedTable: {
    readonly yearCount: number;
    readonly modeCount: number;
    readonly annualGlobals: Float32Array;
    readonly modeSpeedMps: Float32Array;
    readonly modeAlpha: Float32Array;
  },
  year: number,
): YearAngleMetrics {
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
}

/** Computes a 2D vertical cross-section between two cities. */
export function computeViewportCrossSection(params: {
  prepared: PreparedDataset;
  cityNedToEcef: Float64Array;
  edgeAtlas: {
    readonly edgeRangesByCity: Uint32Array;
    readonly terrestrialModeDenseIndexes: Uint32Array;
    readonly terrestrialYearBegin: Int32Array;
    readonly terrestrialYearEnd: Int32Array;
  };
  speedTable: {
    readonly yearCount: number;
    readonly modeCount: number;
    readonly annualGlobals: Float32Array;
    readonly modeAlpha: Float32Array;
  };
  cityAIndex: number;
  cityBIndex: number;
  year: number;
  coneShapeMode: ConeShapeMode;
  modeCurveShapes?: Readonly<Record<number, ModeCurveShape>>;
  modeColors?: Readonly<Record<number, string>>;
}): CrossSection2DResult {
  const {
    prepared,
    cityNedToEcef,
    edgeAtlas,
    speedTable,
    cityAIndex,
    cityBIndex,
    year,
    coneShapeMode,
    modeCurveShapes,
    modeColors,
  } = params;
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
  const roadAlpha = speedTable.annualGlobals[yi * 4 + 2] ?? Math.PI / 4;
  const modeRowOffset = yi * speedTable.modeCount;

  const resolveCityAlpha = (cIdx: number): number => {
    if (coneShapeMode !== "fastest-terrestrial") return roadAlpha;
    let best = roadAlpha;
    const rangeOffset = edgeAtlas.edgeRangesByCity[cIdx * 2 + 0] ?? 0;
    const rangeCount = edgeAtlas.edgeRangesByCity[cIdx * 2 + 1] ?? 0;
    for (let k = 0; k < rangeCount; k += 1) {
      const idx = rangeOffset + k;
      if (
        clampedYear < edgeAtlas.terrestrialYearBegin[idx] ||
        clampedYear > edgeAtlas.terrestrialYearEnd[idx]
      ) {
        continue;
      }
      const mIdx = edgeAtlas.terrestrialModeDenseIndexes[idx];
      const a = speedTable.modeAlpha[modeRowOffset + mIdx];
      if (a !== undefined && a >= 0 && a < best) best = a;
    }
    return best;
  };

  let bestEdgeAlpha: number | undefined;
  let bestEdgeModeName: string | undefined;
  let bestEdgeColor: string | undefined;
  let bestEdgeSmooth = false;
  for (let e = 0; e < prepared.edgeOriginIndexes.length; e += 1) {
    const o = prepared.edgeOriginIndexes[e];
    const d = prepared.edgeDestIndexes[e];
    if (
      !(
        (o === cityAIndex && d === cityBIndex) ||
        (o === cityBIndex && d === cityAIndex)
      )
    ) {
      continue;
    }
    if (
      clampedYear < prepared.edgeYearBegins[e] ||
      clampedYear > prepared.edgeYearEnds[e]
    ) {
      continue;
    }
    const mIdx = prepared.edgeModeDenseIndexes[e];
    const code = prepared.modeCodes[mIdx] ?? mIdx;
    if (modeCurveShapes?.[code] === "ignore") continue;
    if (prepared.modeTerrestrialFlags[mIdx] !== 1) continue;
    const a = speedTable.modeAlpha[modeRowOffset + mIdx];
    if (
      a !== undefined &&
      a >= 0 &&
      (bestEdgeAlpha === undefined || a < bestEdgeAlpha)
    ) {
      bestEdgeAlpha = a;
      bestEdgeModeName = prepared.modeNames[mIdx];
      bestEdgeColor =
        modeColors?.[code] ??
        getDefaultModeColor(code, true, mIdx === prepared.roadDenseIndex);
      bestEdgeSmooth = modeCurveShapes?.[code] === "smooth";
    }
  }

  return computeCrossSection2D({
    cityAIndex,
    cityBIndex,
    cityAName:
      prepared.cityNames[cityAIndex] ?? `#${prepared.cityCodes[cityAIndex]}`,
    cityBName:
      prepared.cityNames[cityBIndex] ?? `#${prepared.cityCodes[cityBIndex]}`,
    cityNedToEcef,
    alphaARad: resolveCityAlpha(cityAIndex),
    alphaBRad: resolveCityAlpha(cityBIndex),
    activeEdgeAlphaRad: bestEdgeAlpha,
    activeEdgeModeName: bestEdgeModeName,
    activeEdgeColor: bestEdgeColor,
    activeEdgeSmooth: bestEdgeSmooth,
  });
}

/** Draws city labels and A/B cross-section pins onto the 2D overlay canvas. */
export function drawLabelsOverlayToCanvas(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  cityCount: number;
  prepared: PreparedDataset;
  showLabels: boolean;
  crossSectionCityA: number | null;
  crossSectionCityB: number | null;
  projection: { start: ProjectionKind; end: ProjectionKind; percent: number };
  projectCityToScreen: (
    cityIndex: number,
    width: number,
    height: number,
    projection: { start: ProjectionKind; end: ProjectionKind; percent: number },
  ) => { x: number; y: number } | null;
}): void {
  const {
    ctx,
    width,
    height,
    cityCount,
    prepared,
    showLabels,
    crossSectionCityA,
    crossSectionCityB,
    projection,
    projectCityToScreen,
  } = params;
  ctx.clearRect(0, 0, width, height);

  if (showLabels) {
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

  if (crossSectionCityA !== null || crossSectionCityB !== null) {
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
