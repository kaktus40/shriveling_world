/**
 * @module src/ui/article-preset
 * Serializable JSON preset format (`ArticlePresetV1`) for exact scientific
 * figure reproducibility (controls, camera state, HUD visibility) and CC-BY
 * attribution metadata for publication exports.
 */

import type { CameraMode, UiControlsState } from "./shell-state.js";

/** Standard CC-BY attribution line for exported publication figures. */
export const CC_BY_ATTRIBUTION =
  "CC-BY — Software: F. Abdou | Data: A. L'Hostis";

/** Exact 3D camera snapshot for reproducible figure framing. */
export interface CameraSnapshot {
  readonly mode: CameraMode;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly orthoHalfHeight?: number;
  readonly alpha?: number;
  readonly beta?: number;
  readonly radius?: number;
}

/** Floating HUD overlay visibility snapshot. */
export interface HudVisibilitySnapshot {
  readonly showAngleProtractor: boolean;
  readonly showTimeScale: boolean;
  readonly showArcsLegend: boolean;
  readonly showYearBadge: boolean;
}

/** Versioned article preset payload (`.json`). */
export interface ArticlePresetV1 {
  readonly schemaVersion: 1;
  readonly createdAt: string;
  readonly datasetId: string;
  readonly controls: Partial<UiControlsState>;
  readonly camera?: CameraSnapshot;
  readonly hud?: HudVisibilitySnapshot;
}

/**
 * Serializes the active visualization configuration into formatted JSON.
 */
export function serializeArticlePreset(input: {
  readonly datasetId: string;
  readonly controls: UiControlsState;
  readonly camera?: CameraSnapshot | null;
  readonly hud?: HudVisibilitySnapshot;
}): string {
  const payload: ArticlePresetV1 = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    datasetId: input.datasetId,
    controls: structuredClone(input.controls),
    ...(input.camera ? { camera: structuredClone(input.camera) } : {}),
    ...(input.hud ? { hud: structuredClone(input.hud) } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates an `ArticlePresetV1` JSON string.
 * Throws an Error when JSON syntax or `schemaVersion` is invalid.
 */
export function parseArticlePreset(jsonText: string): ArticlePresetV1 {
  const raw = JSON.parse(jsonText) as Partial<ArticlePresetV1> | null;
  if (!raw || typeof raw !== "object" || raw.schemaVersion !== 1) {
    throw new Error(
      "Unsupported or invalid article preset (expected schemaVersion: 1)",
    );
  }
  if (
    typeof raw.datasetId !== "string" ||
    !raw.controls ||
    typeof raw.controls !== "object"
  ) {
    throw new Error("Invalid article preset: missing datasetId or controls");
  }
  return raw as ArticlePresetV1;
}
