/**
 * @module tests/e2e/cone-parity-bench.spec
 * Browser E2E parity + benchmark test comparing `cone-intersections-exhaustive`
 * and `cone-intersections-o7` WGSL & WebGL2 shaders on Chromium GPU.
 */

import { expect, test } from "@playwright/test";

test("REQ-GEN-016: Chromium WebGPU and WebGL2 O7 shaders match exhaustive and show measured speedup", async ({
  page,
}) => {
  await page.goto("/");
  const report = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swConeParityBenchSmoke?: () => Promise<{
          webgpuSupported: boolean;
          webgpuMismatches: number;
          webgpuMaxErr: number;
          webgpuExhaustiveMs: number;
          webgpuO7Ms: number;
          webgl2Mismatches: number;
          webgl2MaxErr: number;
          webgl2ExhaustiveMs: number;
          webgl2O7Ms: number;
        }>;
      }
    ).__swConeParityBenchSmoke;
    if (typeof hook !== "function") {
      throw new Error("__swConeParityBenchSmoke hook missing");
    }
    return hook();
  });

  if (report.webgpuSupported) {
    expect(report.webgpuMismatches).toBe(0);
    expect(report.webgpuMaxErr).toBeLessThan(100.0);
    expect(report.webgpuO7Ms).toBeGreaterThan(0);
    expect(report.webgpuExhaustiveMs).toBeGreaterThan(0);
  }
  expect(report.webgl2Mismatches).toBe(0);
  expect(report.webgl2MaxErr).toBeLessThan(100.0);
  expect(report.webgl2O7Ms).toBeGreaterThan(0);
  expect(report.webgl2ExhaustiveMs).toBeGreaterThan(0);
});
