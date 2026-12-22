/**
 * @module tests/gpu/cone-parity-bench.test
 * RED/GREEN tests for L14-CONE-PARITY-BENCH (`REQ-GEN-016`, `T-REQ-GEN-016-B01`):
 * verifies parity-first + benchmark decision harness comparing
 * `cone-intersections-exhaustive` vs `cone-intersections-o7` (Disk-2D).
 */

import { describe, expect, it } from "vitest";
import { runConeParityBenchmark } from "../../src/compute/benchmarks/cone-parity-bench.js";

describe("REQ-GEN-016: cone-parity-bench (T-REQ-GEN-016-B01)", () => {
  it("validates 0-mismatch parity on 20-city irregular cones and measures O7 speedup", () => {
    const report = runConeParityBenchmark({
      cityCount: 20,
      azimuthSampleCount: 72,
      kSelectedNeighbor: 10,
      warmupRuns: 1,
      measuredRuns: 3,
      seed: 42,
    });

    expect(report.parity.mismatches).toBe(0);
    expect(report.parity.falseMisses).toBe(0);
    expect(report.parity.falseHits).toBe(0);
    expect(report.parity.maxErrorMeters).toBeLessThan(1e-2);
    expect(report.parity.passed).toBe(true);

    expect(report.exhaustive.medianMs).toBeGreaterThan(0);
    expect(report.o7.medianMs).toBeGreaterThan(0);
    expect(report.speedup).toBeGreaterThan(1);
    expect(report.decision).toBe("keep-o7");
  });
});
