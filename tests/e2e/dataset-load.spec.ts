/**
 * @module tests/e2e/dataset-load.spec
 * Browser E2E smoke test verifying the module Worker (`dataset.worker.ts`)
 * transfers prepared buffers and reports phase progress.
 */

import { expect, test } from "@playwright/test";

test("REQ-DATA-008: browser module worker loads and transfers prepared dataset", async ({
  page,
}) => {
  await page.goto("/");
  const hasHook = await page.evaluate(
    () =>
      typeof (window as { __swDatasetSmoke?: unknown }).__swDatasetSmoke ===
      "function",
  );
  expect(hasHook).toBe(true);

  const result = await page.evaluate(async () => {
    const fn = (
      window as unknown as {
        __swDatasetSmoke: () => Promise<{
          firstCityCode: number;
          phases: string[];
        }>;
      }
    ).__swDatasetSmoke;
    return fn();
  });

  expect(result.firstCityCode).toBe(10);
  expect(result.phases).toEqual([
    "classify",
    "parse",
    "validate",
    "prepare",
    "enrichment",
  ]);
});
