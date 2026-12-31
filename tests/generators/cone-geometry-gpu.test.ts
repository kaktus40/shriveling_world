/**
 * @module tests/generators/cone-geometry-gpu.test
 * RED/GREEN parity tests for `cone-geometry` GPU runner (`createGpuConeGeometryRunner`)
 * against the CPU oracle (`computeConeGeometry`) across all 4 restriction modes.
 */

import { describe, expect, it } from "vitest";
import {
  type ConeGeometryInput,
  computeConeGeometry,
} from "../../src/compute/generators/cone-geometry/generator.js";
import { createGpuConeGeometryRunner } from "../../src/compute/generators/cone-geometry/gpu-runner.js";
import { buildStaticCityMatrices } from "../../src/compute/generators/static-city-matrices/generator.js";
import type { ConeRestrictionMode } from "../../src/contracts/index.js";

describe("cone-geometry GPU runner parity", () => {
  it("matches computeConeGeometry across all 4 restriction modes", async () => {
    const lonLat = new Float32Array([0.1, 0.4, 0.2, 0.45]);
    const cityNedToEcef = buildStaticCityMatrices(lonLat);
    const cityCount = 2;
    const N = 12;
    const rawConeRimEcef = new Float32Array(cityCount * N * 4);
    const coneAlphaByRay = new Float32Array(cityCount * N);
    const tConesMeters = new Float32Array(cityCount * N);
    const tPaysRadians = new Float32Array(cityCount * 72);

    for (let c = 0; c < cityCount; c += 1) {
      const sx = cityNedToEcef[c * 16 + 12];
      const sy = cityNedToEcef[c * 16 + 13];
      const sz = cityNedToEcef[c * 16 + 14];
      for (let s = 0; s < 72; s += 1) {
        tPaysRadians[c * 72 + s] = 0.08 + 0.02 * Math.sin(s * 0.2);
      }
      for (let r = 0; r < N; r += 1) {
        const idx = c * N + r;
        coneAlphaByRay[idx] = 0.2 + 0.05 * (r % 3);
        tConesMeters[idx] = r % 2 === 0 ? 450_000 : Number.POSITIVE_INFINITY;
        rawConeRimEcef[idx * 4 + 0] =
          sx + 600_000 * Math.cos((r * 2 * Math.PI) / N);
        rawConeRimEcef[idx * 4 + 1] =
          sy + 600_000 * Math.sin((r * 2 * Math.PI) / N);
        rawConeRimEcef[idx * 4 + 2] = sz + 150_000;
        rawConeRimEcef[idx * 4 + 3] = 1;
      }
    }

    const runner = createGpuConeGeometryRunner();
    const modes: ConeRestrictionMode[] = [
      "raw",
      "cones-only",
      "countries-only",
      "countries-and-cones",
    ];
    for (const mode of modes) {
      const input: ConeGeometryInput = {
        cityCount,
        cityNedToEcef,
        rawConeRimEcef,
        coneAlphaByRay,
        tConesMeters,
        tPaysRadians,
        coneRestrictionMode: mode,
        azimuthSampleCount: N,
      };
      const cpu = computeConeGeometry(input);
      const gpu = await runner.run("webgl2", input);
      expect(gpu.coneFinalEcef.length).toBe(cpu.coneFinalEcef.length);
      expect(gpu.coneUvs.length).toBe(cpu.coneUvs.length);
      for (let i = 0; i < cpu.coneFinalEcef.length; i += 1) {
        expect(
          Math.abs(gpu.coneFinalEcef[i] - cpu.coneFinalEcef[i]),
        ).toBeLessThan(1e-2);
      }
      for (let i = 0; i < cpu.coneUvs.length; i += 1) {
        expect(Math.abs(gpu.coneUvs[i] - cpu.coneUvs[i])).toBeLessThan(1e-5);
      }
    }
    runner.dispose();
  });
});
