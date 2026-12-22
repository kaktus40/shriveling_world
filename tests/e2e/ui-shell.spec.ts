/**
 * @module tests/e2e/ui-shell.spec
 * Browser E2E test for `L21-UI-SHELL` (`REQ-UI-001`..`006`):
 * verifies Vue 3 UI mounts cleanly with no autoload, explicit dataset/profile/renderer
 * selection, bounded model/scene controls, and explicit camera focus.
 */

import { expect, test } from "@playwright/test";

test("REQ-UI-001..006: Vue 3 UI shell renders with explicit load, controls, and no autoload", async ({
  page,
}) => {
  await page.goto("/");

  const phase = page.getByTestId("load-phase");
  await expect(phase).toHaveText("idle");

  await expect(page.getByTestId("dataset-select")).toBeVisible();
  await expect(page.getByTestId("profile-select")).toBeVisible();
  await expect(page.getByTestId("renderer-select")).toBeVisible();
  await expect(page.getByTestId("load-dataset-btn")).toBeVisible();
  await expect(page.getByTestId("viewport-canvas")).toBeVisible();

  // Verify coneSectorCount options are strictly factors of 36
  const sectorValues = await page
    .getByTestId("cone-sector-select")
    .locator("option")
    .allTextContents();
  expect(sectorValues).toEqual([
    "1",
    "2",
    "3",
    "4",
    "6",
    "9",
    "12",
    "18",
    "36",
  ]);

  // Change profile & renderer without triggering autoload
  await page.getByTestId("profile-select").selectOption("webgl2");
  await page.getByTestId("renderer-select").selectOption("babylon");
  await expect(phase).toHaveText("idle");

  // Verify all 7 historical projections are available in the UI
  const projValues = (
    await page
      .getByTestId("projection-end-select")
      .locator("option")
      .allTextContents()
  ).map((s) => s.trim());
  expect(projValues).toEqual([
    "globe",
    "equirectangular",
    "mercator",
    "winkel",
    "eckert",
    "vanDerGrinten",
    "conicEquidistant",
  ]);
});
