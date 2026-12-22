/**
 * @module src/scene/adapter
 * Framework-independent scene adapter contracts and boundary ECEF-to-Y-up
 * coordinate conversion (`REQ-SYS-003`, `REQ-CORE-001`).
 * Scene adapters consume published outputs only and never perform scientific calculations.
 */

import type {
  SceneRendererKind,
  SceneTexturesConfig,
} from "../contracts/index.js";
import type { ZeroCopyShareHandle } from "./zero-copy.js";

/** Picking metadata attached to rendered scene primitives. */
export interface PickingMetadata {
  readonly kind: "country" | "cone" | "curve";
  readonly resourceGroup: string;
  readonly entityCount?: number;
}

/** Published mesh/polyline payload consumed by a scene adapter. */
export interface PublishedMeshPayload {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly uvs?: Float32Array;
  readonly shareHandle?: ZeroCopyShareHandle;
  readonly entityCount?: number;
}

/** Published scene groups consumed by `SceneAdapter.applyPublishedOutputs`. */
export interface PublishedScenePayload {
  readonly countries?: PublishedMeshPayload;
  readonly cones?: PublishedMeshPayload;
  readonly curves?: PublishedMeshPayload;
}

/** Summary returned after applying published outputs to a scene. */
export interface SceneApplySummary {
  readonly renderer: SceneRendererKind;
  readonly appliedGroups: readonly ("countries" | "cones" | "curves")[];
}

/** Uniform renderer adapter interface for Babylon.js and Three.js. */
export interface SceneAdapter {
  readonly renderer: SceneRendererKind;
  resetScene(textures?: SceneTexturesConfig): void;
  applyPublishedOutputs(payload: PublishedScenePayload): SceneApplySummary;
  getPickingMetadata(meshName: string): PickingMetadata | undefined;
  clearPrimitives(): void;
  dispose(): void;
}

/**
 * Converts canonical ECEF coordinates `(X, Y, Z)` to renderer Y-up coordinates
 * `(X, Z, -Y)` at the scene adapter boundary.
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
