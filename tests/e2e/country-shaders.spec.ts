/**
 * @module tests/e2e/country-shaders.spec
 * Browser E2E parity test verifying `country-extrusion` and `country-projection`
 * `webgpu.wgsl` and `webgl2.frag` shaders against the CPU/TS oracle.
 */

import { expect, test } from "@playwright/test";

test("REQ-GEN-022: country-extrusion and country-projection WGSL and WebGL2 shaders match CPU oracle", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swCountryShadersSmoke?: () => Promise<{
          webgpuSupported: boolean;
          cpuExtrudedTopH: number;
          gpuExtrudedTopH: number;
          webgl2ExtrudedTopH: number;
          cpuProjected: [number, number, number];
          gpuProjected: [number, number, number];
          webgl2Projected: [number, number, number];
        }>;
      }
    ).__swCountryShadersSmoke;
    if (typeof hook !== "function") {
      throw new Error("__swCountryShadersSmoke hook missing");
    }
    return hook();
  });

  if (result.webgpuSupported) {
    expect(
      Math.abs(result.gpuExtrudedTopH - result.cpuExtrudedTopH),
    ).toBeLessThan(1.0);
    for (let i = 0; i < 3; i += 1) {
      // f32 trig in SwiftShader/WebGPU on 6.371e6 m Earth radius has ~1e-4 relative tolerance
      expect(
        Math.abs(result.gpuProjected[i] - result.cpuProjected[i]),
      ).toBeLessThan(1000.0);
    }
  }

  expect(
    Math.abs(result.webgl2ExtrudedTopH - result.cpuExtrudedTopH),
  ).toBeLessThan(1.0);
  for (let i = 0; i < 3; i += 1) {
    expect(
      Math.abs(result.webgl2Projected[i] - result.cpuProjected[i]),
    ).toBeLessThan(1000.0);
  }
});
