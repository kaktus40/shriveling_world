/**
 * @module tests/e2e/knn-base-shaders.spec
 * Browser E2E parity test verifying the actual `cone-length-knn-base`
 * `webgpu.wgsl` and `webgl2.frag` shaders against the CPU/TS oracle.
 */

import { expect, test } from "@playwright/test";

test("REQ-GEN-008: cone-length-knn-base WGSL and WebGL2 shaders match CPU oracle", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swKnnBaseShadersSmoke?: () => Promise<{
          webgpuSupported: boolean;
          cpuNeighbors: number[];
          gpuNeighbors: number[];
          cpuConeLengthMeters: number;
          gpuConeLengthMeters: number;
          webgl2PairTheta: number;
          cpuPairTheta: number;
          webgl2PairSector: number;
        }>;
      }
    ).__swKnnBaseShadersSmoke;
    if (typeof hook !== "function") {
      throw new Error("__swKnnBaseShadersSmoke hook missing");
    }
    return hook();
  });

  if (result.webgpuSupported) {
    expect(result.gpuNeighbors).toEqual(result.cpuNeighbors);
    expect(
      Math.abs(result.gpuConeLengthMeters - result.cpuConeLengthMeters),
    ).toBeLessThan(1.0);
  }
  expect(result.webgl2PairSector).toBe(0);
  expect(Math.abs(result.webgl2PairTheta - result.cpuPairTheta)).toBeLessThan(
    1e-4,
  );
});
