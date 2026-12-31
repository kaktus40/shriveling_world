/**
 * @module tests/gpu/parity-20-campaign.test
 * Unit/benchmark test for `L24-PARITY` (B1: `DS-PARITY-20`, seed 42, 10 years):
 * verifies deterministic dataset generation, 10 evenly distributed years (bounds included),
 * per-generator timing & memory reporting, and CPU oracle parity across all stages.
 */

import { describe, expect, it } from "vitest";
import {
  buildParity20Dataset,
  runCpuOracleParity20Campaign,
} from "../../src/compute/benchmarks/parity-20-campaign.js";

describe("REQ-GPU / B1: L24-PARITY 20-city 10-year CPU oracle campaign", () => {
  it("runs deterministic 20-city 10-year pipeline with per-generator timings, memory, and 0 mismatches", () => {
    const ds = buildParity20Dataset(42);
    expect(ds.cityCount).toBe(20);
    expect(ds.sampledYears.length).toBe(10);
    expect(ds.sampledYears[0]).toBe(ds.firstYear);
    expect(ds.sampledYears[9]).toBe(ds.lastYear);

    const report = runCpuOracleParity20Campaign({ seed: 42 });
    console.log("B1 PER-GENERATOR MS:", JSON.stringify(report.perGeneratorMs));
    expect(report.cityCount).toBe(20);
    expect(report.sampledYears).toEqual(ds.sampledYears);
    expect(report.perGeneratorMs.length).toBeGreaterThanOrEqual(27);
    expect(report.totalMs).toBeGreaterThan(0);
    expect(report.maxMemoryBytes).toBeGreaterThan(0);
    expect(report.coneO7MaxMismatches).toBe(0);
    expect(report.coneO7MaxErrorMeters).toBeLessThan(1e-2);
    expect(report.curveHeightMaxErrorMeters).toBeLessThan(10.0);
    expect(report.passed).toBe(true);
  });
});
