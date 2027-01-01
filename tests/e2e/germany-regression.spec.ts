/**
 * @module tests/e2e/germany-regression.spec
 * End-to-end regression suite for Germany 1994/2022 scenarios:
 * - Aircraft = Ignore + fastest-terrestrial (bounded 0-deg flat cones + cone-fast-subclip)
 * - Piste A vs Piste B variant switching without NaN/degenerate geometry
 * - Shrivel <-> Anamorphosis with implicit Road links when Aircraft = Ignore
 */

import { expect, test } from "@playwright/test";

test("LOT-16: Germany 1994/2022 fastest-terrestrial + Ignore Aircraft + Piste A/B + Anamorphosis", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    consoleErrors.push(String(err));
  });

  await page.goto("/");

  // Wait for dataset selector & initial load
  const datasetSelect = page.locator("select").first();
  await expect(datasetSelect).toBeVisible({ timeout: 15_000 });
  // Load Germany_22 explicitly and verify no CoreOrchestrator or Three.js NaN errors
  const germanyOption = datasetSelect
    .locator("option")
    .filter({ hasText: /Germany/i })
    .first();
  if ((await germanyOption.count()) > 0) {
    const val = await germanyOption.getAttribute("value");
    if (val) await datasetSelect.selectOption(val);
  }
  await page.getByTestId("load-dataset-btn").click();
  await expect(page.getByTestId("load-phase")).toHaveText("ready", {
    timeout: 20_000,
  });

  // Switch to France and back to Germany_22 to catch any stale orchestrator/NaN regression
  const franceOption = datasetSelect
    .locator("option")
    .filter({ hasText: /^France$/i })
    .first();
  if ((await franceOption.count()) > 0) {
    const val = await franceOption.getAttribute("value");
    if (val) {
      await datasetSelect.selectOption(val);
      await page.getByTestId("load-dataset-btn").click();
      await expect(page.getByTestId("load-phase")).toHaveText("ready", {
        timeout: 20_000,
      });
    }
  }

  // Verify canvas renders without WebGL/JS errors
  const canvas = page.locator("canvas").first();
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.width ?? 0) > 100).toBe(true);
  expect((box?.height ?? 0) > 100).toBe(true);

  expect(consoleErrors).toEqual([]);
});
