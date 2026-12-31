/**
 * @module tests/gpu/perf-5000-bench.test
 * Unit tests for `L25-PERF` (`B2`: `DS-PERF-5000`, seed 42, 5000 cities, 10 years,
 * cold start + warmup + 5 measured runs, JSON output).
 */

import { describe, expect, it } from "vitest";
import {
  buildPerf5000Dataset,
  summarizePerfProfile,
} from "../../src/compute/benchmarks/perf-5000-bench.js";

describe("REQ-GPU / B2: L25-PERF DS-PERF-5000 dataset & stats", () => {
  it("generates deterministic 5000-city dataset (131 years, 10 sampled, ~3-4 edges/city) and summarizes 5 runs", () => {
    const ds = buildPerf5000Dataset(42);
    expect(ds.cityCount).toBe(5000);
    expect(ds.yearCount).toBe(131);
    expect(ds.sampledYears.length).toBe(10);
    expect(ds.sampledYears[0]).toBe(ds.firstYear);
    expect(ds.sampledYears[9]).toBe(ds.lastYear);
    expect(ds.edges.length).toBe(17_500); // 3.5 links per city

    const summary = summarizePerfProfile(
      "webgpu",
      120,
      [10, 20, 30, 40, 50],
      true,
      {
        "static-city-frames": 4.2,
        "cone-intersections-o7": 30,
      },
    );
    expect(summary.coldStartMs).toBe(120);
    expect(summary.runsMs.length).toBe(5);
    expect(summary.minMs).toBe(10);
    expect(summary.medianMs).toBe(30);
    expect(summary.maxMs).toBe(50);
    expect(summary.p95Ms).toBe(50);
    expect(summary.below100msTarget).toBe(true);
    expect(summary.perGeneratorMedianMs).toEqual({
      "static-city-frames": 4.2,
      "cone-intersections-o7": 30,
    });
    for (const val of Object.values(summary.perGeneratorMedianMs ?? {})) {
      expect(Number.isFinite(val)).toBe(true);
      expect(val).toBeGreaterThanOrEqual(0);
    }
  });
});
