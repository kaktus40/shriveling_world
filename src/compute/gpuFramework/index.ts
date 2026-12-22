/**
 * @module src/compute/gpuFramework/index
 * Factory for profile-bound `gpuFramework` instances (`webgpu` via `L17-WEBGPU`,
 * `webgl2` via `L18-WEBGL2`).
 */

import type {
  ComputeProfile,
  ExecutionMode,
  GpuFrameworkService,
} from "../../contracts/index.js";
import {
  createWebGl2Framework,
  type WebGl2FrameworkOptions,
} from "./webgl2/index.js";
import {
  createWebGpuFramework,
  type WebGpuFrameworkOptions,
} from "./webgpu/index.js";

/** Options for `createGpuFrameworkService`. */
export interface GpuFrameworkFactoryOptions {
  readonly webgpu?: WebGpuFrameworkOptions;
  readonly webgl2?: WebGl2FrameworkOptions;
}

/**
 * Creates a `GpuFrameworkService` bound to `profile` and `mode`.
 *
 * @param profile - Compute profile (`webgpu` or `webgl2`).
 * @param mode - Execution mode (`production`, `test`, `debug`).
 * @param options - Optional backend-specific options (`GPUDevice` or `WebGL2RenderingContext`).
 * @returns `GpuFrameworkService` instance.
 */
export function createGpuFrameworkService(
  profile: ComputeProfile,
  mode: ExecutionMode,
  options: GpuFrameworkFactoryOptions = {},
): GpuFrameworkService {
  if (profile === "webgpu") {
    return createWebGpuFramework(mode, options.webgpu);
  }
  return createWebGl2Framework(mode, options.webgl2);
}
