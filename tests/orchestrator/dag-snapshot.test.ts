/**
 * @module tests/orchestrator/dag-snapshot
 * RED/GREEN tests for `CoreOrchestrator.getDagSnapshot()` (left-to-right DAG
 * topology, external sources, final scene sinks, variant active/paused state,
 * and GPU island annotations).
 */

import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";

describe("REQ-ORCH / LOT-A: CoreOrchestrator.getDagSnapshot()", () => {
  it("builds a complete left-to-right DAG snapshot and updates variant active/paused state", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
      createBindGroup: () => ({}),
      createBuffer: () => ({ destroy: () => {} }),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      queue: { writeBuffer: () => {}, submit: () => {} },
    };
    const core = createShrivelingCore({
      webgpuDevice: mockDevice as unknown as GPUDevice,
    });
    const orch = await core.createOrchestrator({
      profile: "webgpu",
      mode: "test",
      generators: readdirSync("src/compute/generators"),
      sceneContext: { renderer: "three", scene: {} },
    });

    const snap = orch.getDagSnapshot?.();
    expect(snap).toBeDefined();
    if (!snap) return;
    expect(snap.nodes.length).toBe(33);
    expect(snap.externalSources.length).toBeGreaterThan(0);
    expect(snap.finalSinks.length).toBeGreaterThan(0);
    expect(snap.edges.length).toBeGreaterThan(0);

    // Every edge must go strictly from a lower topological level to a higher one
    const levelById = new Map(snap.nodes.map((n) => [n.id, n.level]));
    for (const edge of snap.edges) {
      const fromLvl = levelById.get(edge.from) ?? -1;
      const toLvl = levelById.get(edge.to) ?? -1;
      expect(fromLvl).toBeLessThan(toLvl);
    }

    // Variant group exclusivity in snapshot
    const o7 = snap.nodes.find((n) => n.id === "cone-intersections-o7");
    const exh = snap.nodes.find(
      (n) => n.id === "cone-intersections-exhaustive",
    );
    expect(o7?.variantGroup).toBe("cone-intersections");
    expect(o7?.isActive).toBe(true);
    expect(exh?.isActive).toBe(false);

    orch.selectVariant?.("cone-intersections", "cone-intersections-exhaustive");
    const snapAfter = orch.getDagSnapshot?.();
    expect(
      snapAfter?.nodes.find((n) => n.id === "cone-intersections-o7")?.isActive,
    ).toBe(false);
    expect(
      snapAfter?.nodes.find((n) => n.id === "cone-intersections-exhaustive")
        ?.isActive,
    ).toBe(true);

    await orch.dispose();
  });
});
