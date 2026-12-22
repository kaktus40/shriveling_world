/**
 * @module src/core/orchestrator/gpu-framework-stub
 * Reserves the `gpuFramework` service binding point during L2-CORE-SESSION
 * before the full WebGPU/WebGL2 backends are implemented in L17/L18.
 */

import type {
  ComputeProfile,
  ExecutionMode,
  GeneratorManifest,
  GpuFrameworkService,
  OpaqueResourceHandle,
} from "../../contracts/index.js";

/**
 * Creates a minimal `gpuFramework` service instance bound to a single profile.
 *
 * @param profile - Active compute profile (`webgpu` or `webgl2`).
 * @param mode - Active execution mode (`production`, `test`, `debug`).
 * @returns `GpuFrameworkService` instance.
 */
export function createGpuFrameworkService(
  profile: ComputeProfile,
  mode: ExecutionMode,
): GpuFrameworkService {
  const compiled = new Map<string, () => void>();
  let disposed = false;

  return {
    profile,
    compileFromBindingManifest(manifest: GeneratorManifest) {
      if (disposed) {
        throw new Error("gpuFramework has been disposed");
      }
      const launch = () => {};
      compiled.set(manifest.id, launch);
      return launch;
    },
    ...(mode === "test" || mode === "debug"
      ? {
          async readbackInTestMode(_handle: OpaqueResourceHandle) {
            return new Float32Array(0);
          },
        }
      : {}),
    dispose() {
      disposed = true;
      compiled.clear();
    },
  };
}
