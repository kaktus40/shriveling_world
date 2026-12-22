/**
 * @module tests/e2e/curve-height-shader.spec
 * Browser E2E parity test verifying `curve-height-precompute`
 * `webgpu.wgsl` and `webgl2.frag` shaders against the CPU/TS oracle.
 */

import { expect, test } from "@playwright/test";

test("REQ-GEN-019: curve-height-precompute WGSL and WebGL2 shaders match CPU oracle", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swCurveHeightShaderSmoke?: () => Promise<{
          webgpuSupported: boolean;
          cpuInactive: number;
          gpuInactive: number;
          webgl2Inactive: number;
          cpuActive: number;
          gpuActive: number;
          webgl2Active: number;
        }>;
      }
    ).__swCurveHeightShaderSmoke;
    if (typeof hook !== "function") {
      throw new Error("__swCurveHeightShaderSmoke hook missing");
    }
    return hook();
  });

  if (result.webgpuSupported) {
    expect(result.gpuInactive).toBeLessThan(0);
    expect(Math.abs(result.gpuActive - result.cpuActive)).toBeLessThan(10.0);
  }
  expect(result.webgl2Inactive).toBeLessThan(0);
  expect(Math.abs(result.webgl2Active - result.cpuActive)).toBeLessThan(10.0);
});
