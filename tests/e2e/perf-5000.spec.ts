/**
 * @module tests/e2e/perf-5000.spec
 * Browser E2E benchmark for `L25-PERF` (`B2`: `DS-PERF-5000`, 5000 cities,
 * 10 years, cold start + warmup + 5 measured runs on WebGPU & WebGL2, JSON output).
 */

import { expect, test } from "@playwright/test";

test("L25-PERF (B2): 5000-city 10-year WebGPU & WebGL2 benchmark produces JSON report", async ({
  page,
}) => {
  await page.goto("/");
  const report = await page.evaluate(async () => {
    const hook = (
      window as unknown as {
        __swPerf5000Smoke?: () => Promise<{
          cityCount: number;
          edgeCount: number;
          sampledYearsCount: number;
          webgpu: {
            supported: boolean;
            coldStartMs: number;
            minMs: number;
            medianMs: number;
            maxMs: number;
            p95Ms: number;
            below100msTarget: boolean;
            perGeneratorMedianMs?: Record<string, number>;
          };
          webgl2: {
            supported: boolean;
            coldStartMs: number;
            minMs: number;
            medianMs: number;
            maxMs: number;
            p95Ms: number;
            below100msTarget: boolean;
            perGeneratorMedianMs?: Record<string, number>;
          };
        }>;
      }
    ).__swPerf5000Smoke;
    if (typeof hook !== "function") {
      throw new Error("__swPerf5000Smoke hook missing");
    }
    return hook();
  });

  console.log("L25-PERF JSON:", JSON.stringify(report));
  expect(report.cityCount).toBe(5000);
  expect(report.edgeCount).toBe(17500);
  expect(report.sampledYearsCount).toBe(10);
  expect(report.webgl2.supported).toBe(true);
  expect(report.webgl2.coldStartMs).toBeGreaterThan(0);
  expect(report.webgl2.medianMs).toBeGreaterThanOrEqual(0);
  expect(
    report.webgl2.perGeneratorMedianMs?.["static-city-frames"],
  ).toBeGreaterThanOrEqual(0);
  expect(
    report.webgl2.perGeneratorMedianMs?.["cone-intersections-o7"],
  ).toBeGreaterThanOrEqual(0);
  expect(
    report.webgl2.perGeneratorMedianMs?.["cone-geometry"],
  ).toBeGreaterThanOrEqual(0);
  if (report.webgpu.supported) {
    expect(report.webgpu.coldStartMs).toBeGreaterThan(0);
    expect(report.webgpu.medianMs).toBeGreaterThan(0);
    expect(
      report.webgpu.perGeneratorMedianMs?.["cone-intersections-o7"],
    ).toBeGreaterThan(0);
    expect(
      report.webgpu.perGeneratorMedianMs?.["cone-geometry"],
    ).toBeGreaterThan(0);
    expect(
      report.webgpu.perGeneratorMedianMs?.["gpu-island-chain"],
    ).toBeGreaterThan(0);
  }
});
