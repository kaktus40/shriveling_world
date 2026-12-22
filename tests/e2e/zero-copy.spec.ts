/**
 * @module tests/e2e/zero-copy.spec
 * Browser E2E test for `L19-ZERO-COPY` (`REQ-GPU-004`):
 * verifies real Chromium WebGL2 context sharing with Three.js and Babylon.js
 * and documents WebGPU/cross-API fallback behavior.
 */

import { expect, test } from "@playwright/test";

test("REQ-GPU-004: Chromium validates zero-copy sharing and documented fallback for Babylon and Three", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swZeroCopySmoke?: () => Promise<{
          threeWebgl2Mode: string;
          babylonWebgl2Mode: string;
          threeCrossApiFallbackMode: string;
          webgpuSupported: boolean;
          babylonWebgpuMode: string;
        }>;
      }
    ).__swZeroCopySmoke;
    if (typeof hook !== "function") {
      throw new Error("__swZeroCopySmoke hook missing");
    }
    return hook();
  });

  expect(result.threeWebgl2Mode).toBe("zero-copy");
  expect(result.babylonWebgl2Mode).toBe("zero-copy");
  expect(result.threeCrossApiFallbackMode).toBe("fallback");
  if (result.webgpuSupported) {
    expect(result.babylonWebgpuMode).toBe("zero-copy");
  }
});
