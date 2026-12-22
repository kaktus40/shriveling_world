/**
 * @module tests/e2e/webgl2-framework.spec
 * Real Chromium WebGL2 E2E test verifying GLSL 300 es transform-feedback
 * compilation, pre-allocated VAO execution, and test-mode readback.
 */

import { expect, test } from "@playwright/test";

test("REQ-GPU-001: Chromium WebGL2 compiles and executes transform feedback via gpuFramework", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swWebGl2Smoke?: () => Promise<number[]>;
      }
    ).__swWebGl2Smoke;
    if (typeof hook !== "function") {
      return { hasHook: false as const, out: [] };
    }
    const out = await hook();
    return { hasHook: true as const, out };
  });

  expect(result.hasHook).toBe(true);
  expect(result.out).toEqual([2, 4, 6, 8]);
});
