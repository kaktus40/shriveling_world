/**
 * @module src/scene/adapter
 * Framework-independent scene adapter contracts and boundary ECEF-to-Y-up
 * coordinate conversion (`REQ-SYS-003`, `REQ-CORE-001`).
 * Scene adapters consume published outputs only and never perform scientific calculations.
 */

import type {
  ProjectionConfig,
  SceneRendererKind,
  SceneTexturesConfig,
} from "../contracts/index.js";
import type { ZeroCopyShareHandle } from "./zero-copy.js";

/** Picking metadata attached to rendered scene primitives. */
export interface PickingMetadata {
  readonly kind: "country" | "cone" | "curve" | "city";
  readonly resourceGroup: string;
  readonly entityCount?: number;
}

/** Published mesh/polyline payload consumed by a scene adapter. */
export interface PublishedMeshPayload {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
  readonly saddleMask?: Float32Array;
  readonly shareHandle?: ZeroCopyShareHandle;
  readonly entityCount?: number;
  /** When true, `vertices` are unprojected ECEF or lon-lat-h and projected in GPU vertex shader. */
  readonly gpuProjected?: boolean;
  /** When true with `gpuProjected`, `vertices` are `[lonRad, latRad, heightMeters]`. */
  readonly isLonLat?: boolean;
  /** When true for `curves`, render index pairs as line segments rather than triangles. */
  readonly isLineList?: boolean;
  /** Optional active index count for `setDrawRange` without reallocating buffers. */
  readonly drawIndexCount?: number;
}

/** Published scene groups consumed by `SceneAdapter.applyPublishedOutputs`. */
export interface PublishedScenePayload {
  readonly countries?: PublishedMeshPayload;
  readonly cones?: PublishedMeshPayload;
  readonly corridors?: PublishedMeshPayload;
  readonly curves?: PublishedMeshPayload;
  readonly cities?: PublishedMeshPayload;
}

/** Summary returned after applying published outputs to a scene. */
export interface SceneApplySummary {
  readonly renderer: SceneRendererKind;
  readonly appliedGroups: readonly (
    | "countries"
    | "cones"
    | "corridors"
    | "curves"
    | "cities"
  )[];
}

/** Uniform renderer adapter interface for Babylon.js and Three.js. */
export interface SceneAdapter {
  readonly renderer: SceneRendererKind;
  resetScene(textures?: SceneTexturesConfig): void;
  applyPublishedOutputs(payload: PublishedScenePayload): SceneApplySummary;
  setProjection?(projection: ProjectionConfig, zCoeff?: number): void;
  setConeAppearance?(options: {
    useTexture: boolean;
    colorHex: string;
    opacity?: number;
    maskUnderSaddle?: boolean;
  }): void;
  setSaddleAppearance?(options: {
    useTexture: boolean;
    colorHex: string;
  }): void;
  setCurveAppearance?(options: { colorHex: string }): void;
  setLighting?(options: {
    ambient: number;
    intensity: number;
    azimuthDeg: number;
  }): void;
  getPickingMetadata(meshName: string): PickingMetadata | undefined;
  clearPrimitives(): void;
  dispose(): void;
}

/**
 * Converts canonical ECEF coordinates `(X, Y, Z)` to renderer Y-up coordinates
 * `(X, Z, -Y)` at the scene adapter boundary.
 *
 * @param src - Input buffer of packed ECEF `[X, Y, Z]` coordinates (stride 3).
 * @param out - Optional pre-allocated destination buffer for in-place updates.
 * @returns Buffer containing Y-up scene coordinates `(X, Z, -Y)`.
 *
 * @remarks
 * Scientific generators always compute in right-handed ECEF (`Z` = North Pole).
 * Three.js and Babylon.js use Y-up (`Y` = North Pole), so conversion is isolated here
 * and in the GPU projection vertex shaders.
 */
export function ecefToSceneCoords(
  src: Float32Array,
  out?: Float32Array,
): Float32Array {
  const dst =
    out && out.length >= src.length ? out : new Float32Array(src.length);
  for (let i = 0; i + 2 < src.length; i += 3) {
    dst[i] = src[i];
    dst[i + 1] = src[i + 2];
    dst[i + 2] = -src[i + 1];
  }
  return dst;
}
