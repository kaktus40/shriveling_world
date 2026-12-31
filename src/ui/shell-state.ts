/**
 * @module src/ui/shell-state
 * Pure TypeScript UI shell state, bounded parameter validation, and grouped CSV
 * diagnostic helpers (`L21-UI-SHELL`, `REQ-UI-001`..`006`).
 * Contains zero scientific calculations.
 */

import type {
  ComputeProfile,
  ConeRestrictionMode,
  CurveRenderMode,
  ProjectionConfig,
  SceneRendererKind,
} from "../contracts/index.js";

/** Supported projection identifier. */
export type ProjectionKind = ProjectionConfig["start"];

/** Valid `coneSectorCount` values (strictly factors of 36). */
export const VALID_CONE_SECTOR_COUNTS = [1, 2, 3, 4, 6, 9, 12, 18, 36] as const;

/** Loading phase displayed by the UI shell. */
export type UiLoadPhase =
  | "idle"
  | "validating"
  | "preparing"
  | "ready"
  | "error";

/** Single structural CSV validation diagnostic. */
export interface CsvDiagnosticItem {
  readonly file: string;
  readonly line?: number;
  readonly column?: string;
  readonly value?: string;
  readonly message: string;
  readonly level?: "error" | "warning" | "info";
}

/** Diagnostics grouped by CSV filename (`REQ-UI-002`). */
export interface GroupedCsvDiagnostics {
  readonly file: string;
  readonly issues: readonly CsvDiagnosticItem[];
}

/** Layer visibility toggles (`REQ-UI-003`, `REQ-UI-004`). */
export interface LayerVisibilityState {
  readonly countries: boolean;
  readonly cones: boolean;
  readonly curves: boolean;
  readonly cities: boolean;
  readonly labels: boolean;
}

/** Curve display shape (`smooth` = Bezier, `broken` = 2-segment). */
export type CurveShapeMode = "smooth" | "broken";

/** Per-mode curve display shape, including `ignore` (excluded from model). */
export type ModeCurveShape = "smooth" | "broken" | "ignore";

/** Per-terrestrial-mode vertical placement relative to the city plane. */
export type ModeArcElevation = "below" | "above";

/** Camera projection mode (`orthographic` by default, or `perspective`). */
export type CameraMode = "orthographic" | "perspective";

/** Cross-section profile for volumetric terrestrial corridor surfaces. */
export type CorridorProfileMode = "ogive" | "smooth" | "angular" | "far-cone";

/** Cone geometry mode (`deformed` = shaped by fast terrestrial corridors, `road-only` = simple circular cones). */
export type ConeShapeMode = "deformed" | "road-only" | "fastest-terrestrial";

/** Bounded model and scene controls (`REQ-UI-004`). */
export interface UiControlsState {
  readonly year: number;
  readonly projectionStart: ProjectionKind;
  readonly projectionEnd: ProjectionKind;
  readonly projectionPercent: number;
  readonly kSelectedNeighbor: number;
  readonly coneSectorCount: number;
  readonly coneFacetCount: number;
  readonly coneRestrictionMode: ConeRestrictionMode;
  readonly coneShapeMode: ConeShapeMode;
  readonly corridorProfileMode: CorridorProfileMode;
  readonly curveRenderMode: CurveRenderMode;
  readonly curveShape: CurveShapeMode;
  readonly curvePointsPerCurve: number;
  readonly showTerrestrialArcs: boolean;
  readonly arcThickness: number;
  readonly curveColor: string;
  readonly useConeTexture: boolean;
  readonly coneColor: string;
  readonly coneOpacity: number;
  readonly anamorphosisPercent: number;
  readonly useSaddleTexture: boolean;
  readonly saddleColor: string;
  readonly saddleWidthKm: number;
  readonly modeColors: Readonly<Record<number, string>>;
  readonly modeCurveShapes: Readonly<Record<number, ModeCurveShape>>;
  readonly modeArcElevations: Readonly<Record<number, ModeArcElevation>>;
  readonly activeVariants: Readonly<Record<string, string>>;
  readonly cameraMode: CameraMode;
  readonly autoFitScreen: boolean;
  readonly lightAmbient: number;
  readonly lightIntensity: number;
  readonly lightAzimuthDeg: number;
  readonly countryExtrusion: number;
  readonly zCoeff: number;
  readonly visibility: LayerVisibilityState;
}

/** Bounds derived from the active dataset. */
export interface UiControlLimits {
  readonly firstYear: number;
  readonly lastYear: number;
  readonly neighborLimit: number;
}

/** Compact city summary shown on hover (`REQ-UI-005`). */
export interface HoveredCitySummary {
  readonly cityCode: number;
  readonly name: string;
}

/** Full reactive-friendly UI shell state. */
export interface UiShellState {
  selectedDatasetId: string;
  selectedProfile: ComputeProfile;
  selectedRenderer: SceneRendererKind;
  loadPhase: UiLoadPhase;
  diagnostics: GroupedCsvDiagnostics[];
  limits: UiControlLimits;
  controls: UiControlsState;
  hoveredCity: HoveredCitySummary | null;
  selectedCityCode: number | null;
  cameraFocusCount: number;
  lastFocusedCityCode: number | null;
}

/**
 * Groups flat CSV validation issues by `file` while preserving
 * `line`, `column`, `value`, and `message`.
 */
export function groupCsvDiagnostics(
  issues: readonly CsvDiagnosticItem[],
): GroupedCsvDiagnostics[] {
  const byFile = new Map<string, CsvDiagnosticItem[]>();
  for (const issue of issues) {
    const file = issue.file || "unknown";
    const list = byFile.get(file);
    if (list) {
      list.push(issue);
    } else {
      byFile.set(file, [issue]);
    }
  }
  return Array.from(byFile.entries()).map(([file, items]) => ({
    file,
    issues: items,
  }));
}

/**
 * Formats grouped CSV validation diagnostics into a human-readable plain-text
 * report organized by dataset file, line number, column, value, and explanation.
 */
export function formatValidationReportTxt(
  datasetId: string,
  groups: readonly GroupedCsvDiagnostics[],
  generatedAt = new Date().toISOString(),
): string {
  const totalIssues = groups.reduce((sum, g) => sum + g.issues.length, 0);
  const lines: string[] = [
    `Dataset Validation Report: ${datasetId || "dataset"}`,
    `Generated: ${generatedAt}`,
    `Files with issues: ${groups.length}`,
    `Total issues: ${totalIssues}`,
    "",
  ];
  for (const group of groups) {
    lines.push(`=== ${group.file} (${group.issues.length} issue(s)) ===`);
    for (const issue of group.issues) {
      const lineStr = issue.line !== undefined ? String(issue.line) : "?";
      const colStr = issue.column ?? "-";
      const valStr = issue.value ?? "-";
      lines.push(
        `Line ${lineStr} | Column: ${colStr} | Value: ${valStr} | ${issue.message}`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** Returns the resolved `#rrggbb` color for a transport mode code. */
export function getDefaultModeColor(
  modeCode: number,
  terrestrial: boolean,
  isRoad = false,
): string {
  if (isRoad || modeCode === 7) return "#ebdede";
  if (modeCode === 3) return "#10b981";
  if (modeCode === 31) return "#ef4444";
  if (modeCode === 6) return "#d97706";
  if (modeCode === 1) return "#1000ff";
  if (modeCode === 11) return "#8b5cf6";
  if (modeCode === 12) return "#ec4899";
  return terrestrial ? "#94a3b8" : "#0ea5e9";
}

function snapConeSectorCount(value: number): number {
  let best: number = VALID_CONE_SECTOR_COUNTS[0];
  let bestDiff = Math.abs(value - best);
  for (const candidate of VALID_CONE_SECTOR_COUNTS) {
    const diff = Math.abs(value - candidate);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return best;
}

/**
 * Clamps and validates a partial `UiControlsState` update against `limits`.
 */
export function clampUiControls(
  current: UiControlsState,
  patch: Partial<UiControlsState>,
  limits: UiControlLimits,
): UiControlsState {
  const yearRaw = patch.year ?? current.year;
  const year = Math.max(limits.firstYear, Math.min(limits.lastYear, yearRaw));
  const pctRaw = patch.projectionPercent ?? current.projectionPercent;
  const projectionPercent = Math.max(0, Math.min(100, pctRaw));
  const kRaw = patch.kSelectedNeighbor ?? current.kSelectedNeighbor;
  const maxK = Math.min(100, Math.max(0, limits.neighborLimit));
  const kSelectedNeighbor = Math.max(0, Math.min(maxK, Math.round(kRaw)));
  const coneSectorCount = snapConeSectorCount(
    patch.coneSectorCount ?? current.coneSectorCount,
  );
  const anamorphosisPercent = Math.max(
    0,
    Math.min(
      100,
      Math.round(patch.anamorphosisPercent ?? current.anamorphosisPercent),
    ),
  );
  const coneOpacity = Math.max(
    0.2,
    Math.min(1, patch.coneOpacity ?? current.coneOpacity),
  );
  const coneFacetCount = Math.max(
    12,
    Math.min(360, Math.round(patch.coneFacetCount ?? current.coneFacetCount)),
  );
  const countryExtrusion = Math.max(
    0,
    Math.min(90, patch.countryExtrusion ?? current.countryExtrusion),
  );
  const zCoeff = Math.max(0.05, Math.min(20, patch.zCoeff ?? current.zCoeff));
  const lightAmbient = Math.max(
    0,
    Math.min(1, patch.lightAmbient ?? current.lightAmbient),
  );
  const lightIntensity = Math.max(
    0,
    Math.min(1.5, patch.lightIntensity ?? current.lightIntensity),
  );
  const lightAzimuthDeg =
    (((patch.lightAzimuthDeg ?? current.lightAzimuthDeg) % 360) + 360) % 360;
  const saddleWidthKm = Math.max(
    20,
    Math.min(250, Math.round(patch.saddleWidthKm ?? current.saddleWidthKm)),
  );
  const arcThickness = Math.max(
    1,
    Math.min(50, Math.round(patch.arcThickness ?? current.arcThickness)),
  );
  const curvePointsPerCurve = Math.max(
    6,
    Math.min(
      64,
      Math.round(patch.curvePointsPerCurve ?? current.curvePointsPerCurve),
    ),
  );

  return {
    year,
    projectionStart: patch.projectionStart ?? current.projectionStart,
    projectionEnd: patch.projectionEnd ?? current.projectionEnd,
    projectionPercent,
    kSelectedNeighbor,
    coneSectorCount,
    coneFacetCount,
    coneRestrictionMode:
      patch.coneRestrictionMode ?? current.coneRestrictionMode,
    coneShapeMode: patch.coneShapeMode ?? current.coneShapeMode,
    corridorProfileMode:
      patch.corridorProfileMode ?? current.corridorProfileMode,
    curveRenderMode: patch.curveRenderMode ?? current.curveRenderMode,
    curveShape: patch.curveShape ?? current.curveShape,
    curvePointsPerCurve,
    showTerrestrialArcs:
      patch.showTerrestrialArcs ?? current.showTerrestrialArcs,
    arcThickness,
    curveColor: patch.curveColor ?? current.curveColor,
    useConeTexture: patch.useConeTexture ?? current.useConeTexture,
    coneColor: patch.coneColor ?? current.coneColor,
    coneOpacity,
    anamorphosisPercent,
    useSaddleTexture: patch.useSaddleTexture ?? current.useSaddleTexture,
    saddleColor: patch.saddleColor ?? current.saddleColor,
    saddleWidthKm,
    modeColors: patch.modeColors ?? current.modeColors,
    modeCurveShapes: patch.modeCurveShapes ?? current.modeCurveShapes,
    modeArcElevations: patch.modeArcElevations ?? current.modeArcElevations,
    activeVariants: patch.activeVariants ?? current.activeVariants,
    cameraMode: patch.cameraMode ?? current.cameraMode,
    autoFitScreen: patch.autoFitScreen ?? current.autoFitScreen,
    lightAmbient,
    lightIntensity,
    lightAzimuthDeg,
    countryExtrusion,
    zCoeff,
    visibility: patch.visibility ?? current.visibility,
  };
}

/**
 * Creates a UI shell store managing dataset/profile selection, loading phases,
 * grouped diagnostics, bounded controls, hover, selection, and explicit camera focus.
 */
export function createUiShellStore(
  initialLimits: Partial<UiControlLimits> = {},
  wrapState: <T extends object>(s: T) => T = (s) => s,
) {
  const limits: UiControlLimits = {
    firstYear: initialLimits.firstYear ?? 1960,
    lastYear: initialLimits.lastYear ?? 2020,
    neighborLimit: initialLimits.neighborLimit ?? 100,
  };

  const state: UiShellState = wrapState({
    selectedDatasetId: "19",
    selectedProfile: "webgpu",
    selectedRenderer: "three",
    loadPhase: "idle",
    diagnostics: [],
    limits,
    controls: {
      year: limits.lastYear,
      projectionStart: "globe",
      projectionEnd: "globe",
      projectionPercent: 0,
      kSelectedNeighbor: Math.min(36, limits.neighborLimit),
      coneSectorCount: 36,
      coneFacetCount: 180,
      coneRestrictionMode: "countries-and-cones",
      coneShapeMode: "road-only",
      corridorProfileMode: "smooth",
      curveRenderMode: "polyline",
      curveShape: "smooth",
      curvePointsPerCurve: 24,
      showTerrestrialArcs: true,
      arcThickness: 1,
      curveColor: "#1000ff",
      useConeTexture: true,
      coneColor: "#ebdede",
      coneOpacity: 1,
      anamorphosisPercent: 0,
      useSaddleTexture: true,
      saddleColor: "#16a34a",
      saddleWidthKm: 80,
      modeColors: {},
      modeCurveShapes: {},
      modeArcElevations: {},
      activeVariants: {
        "cone-intersections": "cone-intersections-o7",
        anamorphosis: "time-space-anamorphosis",
      },
      cameraMode: "orthographic",
      autoFitScreen: true,
      lightAmbient: 0.45,
      lightIntensity: 0.75,
      lightAzimuthDeg: 35,
      countryExtrusion: 0,
      zCoeff: 1,
      visibility: {
        countries: false,
        cones: true,
        curves: true,
        cities: true,
        labels: true,
      },
    },
    hoveredCity: null,
    selectedCityCode: null,
    cameraFocusCount: 0,
    lastFocusedCityCode: null,
  });

  return {
    state,
    setDatasetId(id: string) {
      state.selectedDatasetId = id;
    },
    setProfile(profile: ComputeProfile) {
      state.selectedProfile = profile;
    },
    setRenderer(renderer: SceneRendererKind) {
      state.selectedRenderer = renderer;
    },
    setLoadPhase(phase: UiLoadPhase) {
      state.loadPhase = phase;
      if (phase !== "error") {
        state.diagnostics = [];
      }
    },
    setErrorDiagnostics(issues: readonly CsvDiagnosticItem[]) {
      state.loadPhase = "error";
      state.diagnostics = groupCsvDiagnostics(issues);
    },
    setWarningDiagnostics(issues: readonly CsvDiagnosticItem[]) {
      state.diagnostics = groupCsvDiagnostics(issues);
    },
    setLimits(nextLimits: UiControlLimits) {
      state.limits = nextLimits;
      state.controls = clampUiControls(state.controls, {}, nextLimits);
    },
    updateControls(patch: Partial<UiControlsState>) {
      state.controls = clampUiControls(state.controls, patch, state.limits);
    },
    setHoveredCity(city: HoveredCitySummary | null) {
      state.hoveredCity = city;
    },
    selectCity(cityCode: number | null) {
      state.selectedCityCode = cityCode;
    },
    focusSelectedCity() {
      if (state.selectedCityCode !== null) {
        state.cameraFocusCount += 1;
        state.lastFocusedCityCode = state.selectedCityCode;
      }
    },
  };
}
