/**
 * @module src/compute/gpuFramework/index
 * Factory for profile-bound `gpuFramework` instances (`webgpu` via `L17-WEBGPU`,
 * `webgl2` via stub until `L18-WEBGL2`).
 */

import type {
  ComputeProfile,
  ExecutionMode,
  GpuFrameworkService,
} from "../../contracts/index.js";
import { createGpuFrameworkService as createStubGpuFrameworkService } from "../../core/orchestrator/gpu-framework-stub.js";
import {
  createWebGpuFramework,
  type WebGpuFrameworkOptions,
} from "./webgpu/index.js";

/** Options for `createGpuFrameworkService`. */
export interface GpuFrameworkFactoryOptions {
  readonly webgpu?: WebGpuFrameworkOptions;
}

/**
 * Creates a `GpuFrameworkService` bound to `profile` and `mode`.
 *
 * @param profile - Compute profile (`webgpu` or `webgl2`).
 * @param mode - Execution mode (`production`, `test`, `debug`).
 * @param options - Optional backend-specific options (e.g. pre-created `GPUDevice`).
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
  return createStubGpuFrameworkService(profile, mode);
}
