/**
 * @module tests/e2e/scene-adapters.spec
 * Browser E2E test for `L20-SCENE-ADAPTERS`: verifies real `@babylonjs/core`
 * `Scene` and `three` `THREE.Scene` adapters in Chromium.
 */

import { expect, test } from "@playwright/test";

test("REQ-SYS-003 & REQ-CORE-001: Chromium Babylon.js and Three.js adapters apply published meshes and picking metadata", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swSceneAdaptersSmoke?: () => Promise<{
          threeGroups: string[];
          threeCountryKind?: string;
          babylonGroups: string[];
          babylonCountryKind?: string;
        }>;
      }
    ).__swSceneAdaptersSmoke;
    if (typeof hook !== "function") {
      throw new Error("__swSceneAdaptersSmoke hook missing");
    }
    return hook();
  });

  expect(result.threeGroups).toEqual(["countries", "cones", "curves"]);
  expect(result.threeCountryKind).toBe("country");
  expect(result.babylonGroups).toEqual(["countries", "cones", "curves"]);
  expect(result.babylonCountryKind).toBe("country");
});
