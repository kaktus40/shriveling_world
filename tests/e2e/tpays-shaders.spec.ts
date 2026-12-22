/**
 * @module tests/e2e/tpays-shaders.spec
 * Browser E2E parity test verifying `border-raycast-tpays`
 * `webgpu.wgsl` and `webgl2.frag` shaders against the CPU/TS oracle.
 */

import { expect, test } from "@playwright/test";

test("REQ-GEN-012: border-raycast-tpays WGSL and WebGL2 shaders match CPU oracle", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swTpaysShadersSmoke?: () => Promise<{
          webgpuSupported: boolean;
          cpuNorth: number;
          gpuNorth: number;
          cpuEast: number;
          gpuEast: number;
          gpuMissing: number;
          webgl2North: number;
          webgl2East: number;
        }>;
      }
    ).__swTpaysShadersSmoke;
    if (typeof hook !== "function") {
      throw new Error("__swTpaysShadersSmoke hook missing");
    }
    return hook();
  });

  if (result.webgpuSupported) {
    expect(Math.abs(result.gpuNorth - result.cpuNorth)).toBeLessThan(1e-5);
    expect(Math.abs(result.gpuEast - result.cpuEast)).toBeLessThan(1e-5);
    expect(result.gpuMissing).toBeGreaterThan(1e30);
  }
  expect(Math.abs(result.webgl2North - result.cpuNorth)).toBeLessThan(1e-5);
  expect(Math.abs(result.webgl2East - result.cpuEast)).toBeLessThan(1e-5);
});
