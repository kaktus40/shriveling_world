/**
 * @module tests/generators/cone-topology.test
 * RED/GREEN tests for REQ-GEN-013 (`cone-topology`):
 * builds shared triangle index buffer (`C * N * 3`) and UV layout.
 */

import { describe, expect, it } from "vitest";
import { buildConeTopology } from "../../src/compute/generators/cone-topology/generator.js";

describe("REQ-GEN-013: cone-topology", () => {
  it("builds valid triangle indices and base UVs for C cities and N rays", () => {
    const topo = buildConeTopology({
      cityCount: 2,
      azimuthSampleCount: 4,
    });

    // 2 cities * 4 triangles * 3 indices = 24 indices
    expect(topo.coneIndexBuffer.length).toBe(2 * 4 * 3);
    // City 0: apex=0, rim=[1,2,3,4], wrap last triangle (0, 4, 1)
    expect(Array.from(topo.coneIndexBuffer.slice(0, 12))).toEqual([
      0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1,
    ]);
    // City 1: apex=5, rim=[6,7,8,9]
    expect(Array.from(topo.coneIndexBuffer.slice(12, 24))).toEqual([
      5, 6, 7, 5, 7, 8, 5, 8, 9, 5, 9, 6,
    ]);

    // UVs: (C * (N + 1)) * 2
    expect(topo.coneBaseUv.length).toBe(2 * 5 * 2);
  });
});
