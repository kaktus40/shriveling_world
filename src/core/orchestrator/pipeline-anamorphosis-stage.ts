/**
 * @module src/core/orchestrator/pipeline-anamorphosis-stage
 * Agnostic orchestrator stage helpers for year-speed interpolation and
 * orchestrator-driven parameter/variant synchronization (`LOT-B`).
 * Contains zero hardcoded generator names.
 */

import type { Orchestrator } from "../../contracts/index.js";
import type { UiControlsState } from "../../ui/shell-state.js";
import type { PreparedGpuSceneCache } from "./dataset-pipeline.js";

/**
 * Synchronizes active variant selections from UI controls onto `CoreOrchestrator`.
 */
export function syncVariantSelectionsToOrchestrator(
  coreOrchestrator: Orchestrator | null,
  activeVariants: Readonly<Record<string, string>>,
): void {
  if (!coreOrchestrator?.selectVariant || !coreOrchestrator.getVariantGroups) {
    return;
  }
  const available = coreOrchestrator.getVariantGroups();
  for (const vg of available) {
    const wanted = activeVariants[vg.group];
    if (wanted && vg.options.some((o) => o.id === wanted)) {
      coreOrchestrator.selectVariant(vg.group, wanted);
    }
  }
}

/**
 * Triggers a DAG subgraph replay for `triggers` on `CoreOrchestrator` and
 * returns the resulting resource payload `resourceName`.
 */
export async function replayTriggerAndRead<T>(
  coreOrchestrator: Orchestrator | null,
  triggers: readonly string[],
  resourceName: string,
): Promise<T | undefined> {
  if (coreOrchestrator?.replayNow) {
    await coreOrchestrator.replayNow(triggers);
  }
  return coreOrchestrator?.getResourcePayload?.<T>(resourceName);
}

/**
 * Reads deformed city matrices produced by the active anamorphosis variant
 * from `CoreOrchestrator`'s registry, or returns static matrices when disabled.
 */
export function resolveActiveCityMatrices(
  coreOrchestrator: Orchestrator | null,
  cache: PreparedGpuSceneCache<unknown>,
  controls: Pick<UiControlsState, "anamorphosisPercent">,
): Float64Array | Float32Array {
  if (controls.anamorphosisPercent <= 0 || cache.cityCount <= 0) {
    return cache.cityNedToEcef;
  }
  const deformed = coreOrchestrator?.getResourcePayload?.<
    Float64Array | Float32Array
  >("deformedCityNedToEcef");
  return deformed ?? cache.cityNedToEcef;
}

/**
 * Linearly interpolates annual globals, mode alphas, and mode speeds for
 * fractional years during temporal animation.
 */
export function interpolateYearSpeedTables(
  speedTable: PreparedGpuSceneCache<unknown>["speedTable"],
  yearFloat: number,
  yearCount: number,
): {
  yearIndex: number;
  activeAnnualGlobals: Float32Array;
  activeModeAlpha: Float32Array;
  activeModeSpeedMps: Float32Array;
} {
  const yearIndex = Math.floor(yearFloat);
  const yearNext = Math.min(yearCount - 1, yearIndex + 1);
  const yearFrac = yearFloat - yearIndex;

  if (yearFrac <= 1e-4 || yearNext <= yearIndex) {
    return {
      yearIndex,
      activeAnnualGlobals: speedTable.annualGlobals,
      activeModeAlpha: speedTable.modeAlpha,
      activeModeSpeedMps: speedTable.modeSpeedMps,
    };
  }

  const activeAnnualGlobals = new Float32Array(speedTable.annualGlobals);
  const b0 = yearIndex * 4;
  const b1 = yearNext * 4;
  for (let k = 0; k < 4; k += 1) {
    activeAnnualGlobals[b0 + k] =
      speedTable.annualGlobals[b0 + k] * (1 - yearFrac) +
      speedTable.annualGlobals[b1 + k] * yearFrac;
  }

  const activeModeAlpha = new Float32Array(speedTable.modeAlpha);
  const activeModeSpeedMps = new Float32Array(speedTable.modeSpeedMps);
  const r0 = yearIndex * speedTable.modeCount;
  const r1 = yearNext * speedTable.modeCount;
  for (let m = 0; m < speedTable.modeCount; m += 1) {
    const a0 = speedTable.modeAlpha[r0 + m];
    const a1 = speedTable.modeAlpha[r1 + m];
    activeModeAlpha[r0 + m] =
      a0 >= 0 && a1 >= 0 ? a0 * (1 - yearFrac) + a1 * yearFrac : a0;
    const s0 = speedTable.modeSpeedMps[r0 + m];
    const s1 = speedTable.modeSpeedMps[r1 + m];
    activeModeSpeedMps[r0 + m] =
      s0 >= 0 && s1 >= 0 ? s0 * (1 - yearFrac) + s1 * yearFrac : s0;
  }

  return {
    yearIndex,
    activeAnnualGlobals,
    activeModeAlpha,
    activeModeSpeedMps,
  };
}
