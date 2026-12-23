/**
 * @module tests/e2e/full-scenarios.spec
 * End-to-end Playwright functional parity scenarios for `L23-E2E`:
 * explicit load, year change, projection change, city selection & persistence,
 * dataset replacement, and grouped CSV diagnostics on error.
 */

import { expect, test } from "@playwright/test";

test("L23-E2E: load, year, projection, selection, dataset replacement, and CSV errors", async ({
  page,
}) => {
  await page.goto("/");

  // 1. Explicit load (no autoload)
  const phase = page.getByTestId("load-phase");
  await expect(phase).toHaveText("idle");
  await page.getByTestId("dataset-select").selectOption("19");
  await page.getByTestId("load-dataset-btn").click();
  await expect(phase).toHaveText("ready");
  const summary = page.getByTestId("loaded-summary");
  await expect(summary).toContainText("19: 280 cities");

  // 2. Search & select a city, verify inspection & explicit camera focus
  await page.getByTestId("tab-cities").click();
  await page.getByTestId("query-input").fill("Brive");
  const firstResult = page.getByTestId("query-result-item").first();
  await expect(firstResult).toBeVisible();
  await firstResult.click();

  const selectedCity = page.getByTestId("selected-city");
  await expect(selectedCity).toBeVisible();
  const initialCityText = await selectedCity.textContent();
  await expect(page.getByTestId("camera-focus-count")).toHaveText("0");

  // 3. Year & projection changes preserve selection without moving camera
  await page.getByTestId("year-slider").fill("1990");
  await page.getByTestId("year-slider").dispatchEvent("input");
  await page
    .getByTestId("projection-end-select")
    .selectOption("equirectangular");
  await expect(selectedCity).toContainText(
    initialCityText?.split("(")[0].trim() ?? "",
  );
  await expect(page.getByTestId("camera-focus-count")).toHaveText("0");

  // Explicit camera focus
  await page.getByTestId("focus-camera-btn").click();
  await expect(page.getByTestId("camera-focus-count")).toHaveText("1");

  // 4. Dataset replacement ("19" -> valid custom upload)
  await page.getByTestId("tab-general").click();
  await page.getByTestId("csv-file-input").setInputFiles([
    {
      name: "cities.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "cityCode,cityName,latitude,longitude\n1,Alpha,48.8,2.3\n2,Beta,45.7,4.8\n",
      ),
    },
    {
      name: "transport_modes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("code,name,terrestrial\n1,road,1\n"),
    },
    {
      name: "transport_mode_speed.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("transportModeCode,year,speedKPH\n1,2000,60\n"),
    },
    {
      name: "transport_network.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "cityCodeOri,cityCodeDes,transportModeCode,eYearBegin,eYearEnd\n1,2,1,2000,2020\n",
      ),
    },
  ]);
  await expect(phase).toHaveText("ready");
  await expect(summary).toContainText("custom-upload: 2 cities, 1 edges");

  // 5. Structural CSV error via custom file upload shows grouped diagnostics and preserves previous valid dataset
  await page.getByTestId("csv-file-input").setInputFiles([
    {
      name: "cities.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "cityCode,cityName,latitude,longitude\n1,BadCity,99.5,2.3\n",
      ),
    },
    {
      name: "transport_modes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("code,name,terrestrial\n1,road,1\n"),
    },
    {
      name: "transport_mode_speed.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("transportModeCode,year,speedKPH\n1,2000,60\n"),
    },
    {
      name: "transport_network.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "cityCodeOri,cityCodeDes,transportModeCode,eYearBegin,eYearEnd\n1,1,1,2000,2020\n",
      ),
    },
  ]);

  const diag = page.getByTestId("diagnostics-panel");
  await expect(diag).toBeVisible();
  await expect(page.getByTestId("export-diagnostics-btn")).toBeVisible();
  await expect(page.getByTestId("angle-protractor")).toBeVisible();
  await expect(diag).toContainText("cities.csv");
  await expect(diag).toContainText("L2");
  await expect(diag).toContainText("99.5");
  // Previous valid dataset remains published
  await expect(summary).toContainText("custom-upload: 2 cities, 1 edges");
});
