/**
 * @module tests/e2e/cone-exhaustive-shader.spec
 * Browser E2E parity test verifying `cone-intersections-exhaustive/shaders/webgpu.wgsl`
 * against the CPU/TS oracle on Chromium WebGPU.
 */

import { expect, test } from "@playwright/test";

test("REQ-GEN-015: cone-intersections-exhaustive WGSL shader matches CPU oracle", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swConeExhaustiveSmoke?: () => Promise<{
          webgpuSupported: boolean;
          cpuHit0: number;
          gpuHit0: number;
          gpuMiss6: number;
        }>;
      }
    ).__swConeExhaustiveSmoke;
    if (typeof hook !== "function") {
      throw new Error("__swConeExhaustiveSmoke hook missing");
    }
    return hook();
  });

  if (result.webgpuSupported) {
    expect(Math.abs(result.gpuHit0 - result.cpuHit0)).toBeLessThan(1.0);
    expect(result.gpuMiss6).toBeGreaterThan(1e30);
  }
});
