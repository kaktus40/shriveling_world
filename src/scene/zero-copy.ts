/**
 * @module src/scene/zero-copy
 * Zero-copy GPU-to-renderer sharing probes and documented fallback handles
 * for Babylon.js and Three.js across `webgpu` and `webgl2` profiles (`REQ-GPU-004`).
 * No scientific computation or global CPU snapshots are performed here.
 */

import type { ComputeProfile } from "../contracts/index.js";

/** Supported renderer adapter targets. */
export type RendererTarget = "babylon" | "three";

/** Result mode of a zero-copy sharing probe or handle. */
export type ZeroCopyMode = "zero-copy" | "fallback";

/** Static capability entry describing zero-copy support and fallback per `(renderer, profile)`. */
export interface ZeroCopyMatrixEntry {
  readonly renderer: RendererTarget;
  readonly profile: ComputeProfile;
  readonly zeroCopyMechanism: string;
  readonly requiresSharedContext: boolean;
  readonly documentedFallback: string;
}

/**
 * Normative zero-copy support matrix for Babylon.js and Three.js across
 * `webgpu` and `webgl2` compute profiles (`REQ-GPU-004`).
 */
export const ZERO_COPY_SUPPORT_MATRIX: readonly ZeroCopyMatrixEntry[] = [
  {
    renderer: "babylon",
    profile: "webgpu",
    zeroCopyMechanism:
      "Shared GPUDevice + GPUBuffer (VERTEX|STORAGE) wrapped in Babylon WebGPUDataBuffer",
    requiresSharedContext: true,
    documentedFallback:
      "When GPUDevice is not shared or WebGPUEngine is unavailable, stage buffer via explicit transfer without altering contracts.",
  },
  {
    renderer: "babylon",
    profile: "webgl2",
    zeroCopyMechanism:
      "Shared WebGL2RenderingContext + direct WebGLBuffer/WebGLTexture binding",
    requiresSharedContext: true,
    documentedFallback:
      "When WebGL2RenderingContext differs, readback/re-upload via staged Float32Array.",
  },
  {
    renderer: "three",
    profile: "webgpu",
    zeroCopyMechanism:
      "Three.js WebGPURenderer sharing GPUDevice + StorageBufferAttribute",
    requiresSharedContext: true,
    documentedFallback:
      "Standard THREE.WebGLRenderer cannot directly bind WebGPU GPUBuffers across APIs; fall back to staged upload or use webgl2 compute profile.",
  },
  {
    renderer: "three",
    profile: "webgl2",
    zeroCopyMechanism:
      "Shared WebGL2RenderingContext ({ canvas, context: gl }) + direct WebGLBuffer/WebGLTexture binding",
    requiresSharedContext: true,
    documentedFallback:
      "When WebGL2RenderingContext differs, stage buffer via explicit transfer.",
  },
] as const;

/** Input options for `probeZeroCopySupport`. */
export interface ZeroCopyProbeOptions {
  readonly renderer: RendererTarget;
  readonly profile: ComputeProfile;
  readonly sharedDevice?: unknown;
  readonly rendererDevice?: unknown;
  readonly sharedGl?: WebGL2RenderingContext | null;
  readonly rendererGl?: WebGL2RenderingContext | null;
  readonly webgpuRendererAvailable?: boolean;
}

/** Result returned by `probeZeroCopySupport`. */
export interface ZeroCopyProbeResult {
  readonly renderer: RendererTarget;
  readonly profile: ComputeProfile;
  readonly supported: boolean;
  readonly mode: ZeroCopyMode;
  readonly mechanism: string;
  readonly fallbackReason?: string;
}

/**
 * Evaluates whether zero-copy GPU-to-renderer sharing is active for the given
 * `(renderer, profile)` and runtime context/device handles, returning a
 * documented fallback reason when unsupported (`REQ-GPU-004`).
 */
export function probeZeroCopySupport(
  options: ZeroCopyProbeOptions,
): ZeroCopyProbeResult {
  const { renderer, profile } = options;

  if (profile === "webgpu") {
    if (renderer === "three" && options.webgpuRendererAvailable === false) {
      return {
        renderer,
        profile,
        supported: false,
        mode: "fallback",
        mechanism: "staged-transfer",
        fallbackReason:
          "THREE.WebGLRenderer cannot bind WebGPU GPUBuffers directly without WebGPURenderer sharing GPUDevice.",
      };
    }

    if (
      options.sharedDevice !== undefined &&
      options.rendererDevice !== undefined &&
      options.sharedDevice === options.rendererDevice
    ) {
      return {
        renderer,
        profile,
        supported: true,
        mode: "zero-copy",
        mechanism:
          renderer === "babylon"
            ? "babylon-shared-gpu-device"
            : "three-webgpu-shared-device",
      };
    }

    return {
      renderer,
      profile,
      supported: false,
      mode: "fallback",
      mechanism: "staged-transfer",
      fallbackReason:
        "Compute GPUDevice and renderer GPUDevice are not identical or unavailable.",
    };
  }

  // WebGL2 profile
  if (
    options.sharedGl != null &&
    options.rendererGl != null &&
    options.sharedGl === options.rendererGl
  ) {
    return {
      renderer,
      profile,
      supported: true,
      mode: "zero-copy",
      mechanism:
        renderer === "babylon"
          ? "babylon-shared-webgl2-context"
          : "three-shared-webgl2-context",
    };
  }

  return {
    renderer,
    profile,
    supported: false,
    mode: "fallback",
    mechanism: "staged-transfer",
    fallbackReason:
      "Compute WebGL2RenderingContext and renderer WebGL2RenderingContext are not shared.",
  };
}

/** Input options for `createZeroCopyShareHandle`. */
export interface ZeroCopyShareHandleOptions extends ZeroCopyProbeOptions {
  readonly resourceId: string;
  readonly byteLength: number;
  readonly nativeBuffer?: unknown;
}

/** Output handle passed to renderer adapters without changing generator contracts. */
export interface ZeroCopyShareHandle {
  readonly resourceId: string;
  readonly byteLength: number;
  readonly renderer: RendererTarget;
  readonly profile: ComputeProfile;
  readonly mode: ZeroCopyMode;
  readonly mechanism: string;
  readonly nativeBuffer?: unknown;
  readonly fallbackReason?: string;
}

/**
 * Creates a renderer share handle for a published GPU resource.
 * Uses zero-copy binding when supported and falls back cleanly otherwise.
 */
export function createZeroCopyShareHandle(
  options: ZeroCopyShareHandleOptions,
): ZeroCopyShareHandle {
  const probe = probeZeroCopySupport(options);
  if (probe.supported) {
    return {
      resourceId: options.resourceId,
      byteLength: options.byteLength,
      renderer: options.renderer,
      profile: options.profile,
      mode: "zero-copy",
      mechanism: probe.mechanism,
      nativeBuffer: options.nativeBuffer,
    };
  }

  return {
    resourceId: options.resourceId,
    byteLength: options.byteLength,
    renderer: options.renderer,
    profile: options.profile,
    mode: "fallback",
    mechanism: probe.mechanism,
    fallbackReason: probe.fallbackReason,
  };
}
