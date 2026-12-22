/**
 * @module tests/e2e/parity-20.spec
 * Browser E2E parity campaign for `L24-PARITY` (`B1`: `DS-PARITY-20`, seed 42,
 * 10 evenly distributed years) verifying WebGPU and WebGL2 against CPU oracle.
 */

import { expect, test } from "@playwright/test";

test("L24-PARITY (B1): 20-city 10-year WebGPU & WebGL2 parity matches CPU oracle", async ({
  page,
}) => {
  await page.goto("/");
  const report = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swParity20Smoke?: () => Promise<{
          cityCount: number;
          sampledYearsCount: number;
          webgpuSupported: boolean;
          webgpuConeMismatches: number;
          webgpuConeMaxErr: number;
          webgpuCurveMaxErr: number;
          webgpuCountryMaxErr: number;
          webgl2ConeMismatches: number;
          webgl2ConeMaxErr: number;
          webgl2CurveMaxErr: number;
          webgl2CountryMaxErr: number;
          totalGpuMs: number;
          totalWebgl2Ms: number;
        }>;
      }
    ).__swParity20Smoke;
    if (typeof hook !== "function") {
      throw new Error("__swParity20Smoke hook missing");
    }
    return hook();
  });

  expect(report.cityCount).toBe(20);
  expect(report.sampledYearsCount).toBe(10);

  if (report.webgpuSupported) {
    // Allow < 0.1% grazing-ray f32/f64 boundary differences across 14,400 rays
    expect(report.webgpuConeMismatches).toBeLessThanOrEqual(10);
    expect(report.webgpuCurveMaxErr).toBeLessThan(10.0);
    expect(report.webgpuCountryMaxErr).toBeLessThan(1000.0);
  }

  expect(report.webgl2ConeMismatches).toBeLessThanOrEqual(10);
  expect(report.webgl2CurveMaxErr).toBeLessThan(10.0);
  expect(report.webgl2CountryMaxErr).toBeLessThan(1000.0);
});
