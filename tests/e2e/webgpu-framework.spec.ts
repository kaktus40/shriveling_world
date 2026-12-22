/**
 * @module tests/e2e/webgpu-framework.spec
 * Real Chromium WebGPU E2E test verifying shader compilation, 64-thread
 * compute dispatch, and test-mode GPU readback via `WebGpuFramework`.
 */

import { expect, test } from "@playwright/test";

test("REQ-GPU-008: Chromium WebGPU compiles and executes a compute shader via gpuFramework", async ({
  page,
}) => {
  await page.goto("/");
  const hasWebGpu = await page.evaluate(() => "gpu" in navigator);
  test.skip(!hasWebGpu, "WebGPU API is not exposed in this browser");

  const result = await page.evaluate(async () => {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      return { supported: false as const };
    }
    const device = await adapter.requestDevice();
    const hook = (
      window as unknown as {
        __swWebGpuSmoke?: (dev: GPUDevice) => Promise<number[]>;
      }
    ).__swWebGpuSmoke;
    if (typeof hook !== "function") {
      return { supported: true as const, hasHook: false as const, out: [] };
    }
    const out = await hook(device);
    return { supported: true as const, hasHook: true as const, out };
  });

  if (!result.supported) {
    test.skip(true, "No WebGPU adapter available in headless Chromium");
  }

  expect(result.hasHook).toBe(true);
  expect(result.out).toEqual([10, 20, 30, 40]);
});
