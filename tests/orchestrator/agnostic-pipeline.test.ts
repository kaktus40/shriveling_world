/**
 * @module tests/orchestrator/agnostic-pipeline
 * RED/GREEN architectural & functional tests ensuring `on-demand-pipeline.ts`,
 * `pipeline-cone-stage.ts`, and `pipeline-anamorphosis-stage.ts` do not
 * hardcode generator IDs, variant tracks, or manual GPU-island calls, and
 * instead delegate execution to `CoreOrchestrator.replayNow()`.
 */

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";

const FORBIDDEN_GENERATOR_LITERALS = [
  "cone-intersections-o7",
  "cone-intersections-exhaustive",
  "cone-fast-subclip",
  "cone-flat-junction",
  "cone-flat-junction-dual-ring",
  "cone-geometry",
  "raw-cones",
  "time-space-anamorphosis",
  "time-space-anamorphosis-azimuthal",
  "curve-geometry",
  "curve-topology",
  "terrestrial-arcs",
  "terrestrial-corridor-surface",
  "beginGpuIsland",
  "endGpuIsland",
];

describe("REQ-ORCH / LOT-B: Agnostic on-demand pipeline & CoreOrchestrator.replayNow", () => {
  it("on-demand-pipeline, pipeline-cone-stage, pipeline-curve-stage, and pipeline-anamorphosis-stage contain no hardcoded generator names or manual GPU islands", () => {
    const files = [
      "src/core/orchestrator/on-demand-pipeline.ts",
      "src/core/orchestrator/pipeline-cone-stage.ts",
      "src/core/orchestrator/pipeline-curve-stage.ts",
      "src/core/orchestrator/pipeline-anamorphosis-stage.ts",
    ];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const token of FORBIDDEN_GENERATOR_LITERALS) {
        expect(src).not.toContain(token);
      }
    }
  });

  it("CoreOrchestrator.replayNow() executes the dirty subgraph and respects selectVariant()", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
      createBindGroup: () => ({}),
      createBuffer: () => ({ destroy: () => {} }),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createCommandEncoder: () => ({
        beginComputePass: () => ({
          setPipeline: () => {},
          setBindGroup: () => {},
          dispatchWorkgroups: () => {},
          end: () => {},
        }),
        copyBufferToBuffer: () => {},
        finish: () => ({}),
      }),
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

    orch.selectVariant?.("cone-intersections", "cone-intersections-exhaustive");
    const executed = await orch.replayNow?.(["year"]);
    expect(Array.isArray(executed)).toBe(true);
    expect(executed).toContain("cone-intersections-exhaustive");
    expect(executed).not.toContain("cone-intersections-o7");

    await orch.dispose();
  });
});
