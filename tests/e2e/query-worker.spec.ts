/**
 * @module tests/e2e/query-worker.spec
 * Browser E2E test for `L22-QUERY` (`REQ-GEN-023`, `REQ-UI-007`):
 * verifies real module Worker `query.worker.ts` indexing, filtering, and inspection in Chromium.
 */

import { expect, test } from "@playwright/test";

test("REQ-GEN-023 & REQ-UI-007: browser query worker indexes and filters without stale results", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swQueryWorkerSmoke?: () => Promise<{
          searchCityCodes: number[];
          inspectedCityName?: string;
        }>;
      }
    ).__swQueryWorkerSmoke;
    if (typeof hook !== "function") {
      throw new Error("__swQueryWorkerSmoke hook missing");
    }
    return hook();
  });

  expect(result.searchCityCodes).toEqual([10]);
  expect(result.inspectedCityName).toBe("Paris");
});
