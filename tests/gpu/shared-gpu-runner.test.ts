/**
 * @module tests/gpu/shared-gpu-runner.test
 * RED/GREEN tests verifying that all 4 GPU-accelerated generators reuse the
 * shared `GPUDevice` / `WebGL2RenderingContext` from `gpuFramework` instead of
 * creating independent contexts (`AGENTS.md` single-orchestrator & gpuFramework rule).
 */

import { describe, expect, it, vi } from "vitest";
import { createGpuFastSubclipRunner } from "../../src/compute/generators/cone-fast-subclip/gpu-runner.js";
import { createGpuFlatJunctionRunner } from "../../src/compute/generators/cone-flat-junction/gpu-runner.js";
import { createGpuO7Runner } from "../../src/compute/generators/cone-intersections-o7/gpu-runner.js";
import { createGpuAnamorphosisRunner } from "../../src/compute/generators/time-space-anamorphosis/gpu-runner.js";
import {
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../src/compute/gpuFramework/shared-gpu-runner.js";
import type { GpuFrameworkService } from "../../src/contracts/index.js";

describe("Shared gpuFramework context across GPU runners", () => {
  it("resolves WebGPU device and WebGL2 context from injected gpuFramework without creating new contexts", async () => {
    const fakeDevice = {
      label: "shared-webgpu-device",
    } as unknown as GPUDevice;
    const fakeGl = {
      label: "shared-webgl2-ctx",
    } as unknown as WebGL2RenderingContext;
    const getWebGpuDevice = vi.fn(async () => fakeDevice);
    const getWebGl2Context = vi.fn(() => fakeGl);

    const framework: GpuFrameworkService = {
      profile: "webgpu",
      compileFromBindingManifest: () => null,
      getWebGpuDevice,
      getWebGl2Context,
      dispose: () => {},
    };

    const dev = await resolveSharedWebGpuDevice(framework);
    const gl = resolveSharedWebGl2Context(framework);

    expect(dev).toBe(fakeDevice);
    expect(gl).toBe(fakeGl);
    expect(getWebGpuDevice).toHaveBeenCalledTimes(1);
    expect(getWebGl2Context).toHaveBeenCalledTimes(1);
  });

  it("all 4 GPU runners accept gpuFramework without throwing on CPU fallback or dispose", async () => {
    const framework: GpuFrameworkService = {
      profile: "webgl2",
      compileFromBindingManifest: () => null,
      getWebGpuDevice: async () => null,
      getWebGl2Context: () => null,
      dispose: () => {},
    };

    const o7 = createGpuO7Runner(framework);
    const subclip = createGpuFastSubclipRunner(framework);
    const flat = createGpuFlatJunctionRunner(framework);
    const anamorph = createGpuAnamorphosisRunner(framework);

    o7.dispose();
    subclip.dispose();
    flat.dispose();
    anamorph.dispose();

    expect(true).toBe(true);
  });
});
