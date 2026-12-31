/**
 * @module tests/orchestrator/gpu-island-chaining.test
 * RED/GREEN tests for GPU-island chaining (`planGpuIslands`, shared
 * `GPUCommandEncoder` batching in `gpuFramework`, GPU-resident resource hand-off,
 * and boundary-only CPU readback in `executeReplaySubgraph`).
 */

import { describe, expect, it, vi } from "vitest";
import { createWebGpuFramework } from "../../src/compute/gpuFramework/webgpu/index.js";
import type {
  Generator,
  GeneratorManifest,
  GpuFrameworkService,
} from "../../src/contracts/index.js";
import { buildAndValidateDag } from "../../src/core/orchestrator/dag.js";
import {
  executeReplaySubgraph,
  planGpuIslands,
} from "../../src/core/orchestrator/replay.js";
import { ResourceRegistry } from "../../src/core/orchestrator/resource-registry.js";

function makeRef(
  name: string,
  publish = false,
  location: "cpu" | "gpu" = "gpu",
) {
  return {
    name,
    type: "Float32Array",
    scope: "on-demand" as const,
    lifetime: "persistent" as const,
    location,
    optional: false,
    publish,
  };
}

function makeManifest(
  id: string,
  kind: "cpu" | "gpu" | "hybrid",
  inputs: GeneratorManifest["inputs"],
  outputs: GeneratorManifest["outputs"],
  triggers: string[],
  dependencies: string[] = [],
): GeneratorManifest {
  return {
    id,
    version: "1.0.0",
    kind,
    ownerModule: `src/compute/generators/${id}/index.ts`,
    inputs,
    outputs,
    dependencies,
    bindings: [],
    scopes: ["on-demand"],
    sizePolicy: { mode: "derived", owner: "orchestrator" },
    numeric: { units: "none", precision: "f32" },
    triggers,
    validation: [{ kind: "finite", target: outputs[0]?.name ?? "out" }],
  };
}

describe("GPU-island chaining in replay & gpuFramework", () => {
  it("partitions cpu -> gpu -> gpu -> cpu into islands and marks only boundary/sink outputs for readback", () => {
    const mCpuIn = makeManifest(
      "cpu-in",
      "cpu",
      [],
      [makeRef("raw", false, "cpu")],
      ["year"],
    );
    const mGpuA = makeManifest(
      "gpu-a",
      "gpu",
      [makeRef("raw", false, "cpu")],
      [makeRef("midGpu", false, "gpu")],
      [],
      ["cpu-in"],
    );
    const mGpuB = makeManifest(
      "gpu-b",
      "gpu",
      [makeRef("midGpu", false, "gpu")],
      [makeRef("outGpu", false, "gpu")],
      [],
      ["gpu-a"],
    );
    const mCpuOut = makeManifest(
      "cpu-out",
      "cpu",
      [makeRef("outGpu", false, "gpu")],
      [makeRef("final", true, "cpu")],
      [],
      ["gpu-b"],
    );

    const dag = buildAndValidateDag([mCpuOut, mGpuB, mGpuA, mCpuIn], "test");
    const plan = planGpuIslands(dag, ["cpu-in", "gpu-a", "gpu-b", "cpu-out"]);

    expect(plan.islands).toEqual([
      { kind: "cpu", generatorIds: ["cpu-in"] },
      { kind: "gpu", generatorIds: ["gpu-a", "gpu-b"] },
      { kind: "cpu", generatorIds: ["cpu-out"] },
    ]);
    // midGpu stays on GPU between gpu-a and gpu-b (no CPU readback)
    expect(plan.readbackOutputs.has("midGpu")).toBe(false);
    // outGpu crosses GPU -> CPU boundary (cpu-out) so it MUST be read back
    expect(plan.readbackOutputs.has("outGpu")).toBe(true);
  });

  it("calls beginGpuIsland once and endGpuIsland once per contiguous GPU island during executeReplaySubgraph", async () => {
    const mGpuA = makeManifest(
      "gpu-a",
      "gpu",
      [],
      [makeRef("midGpu")],
      ["year"],
    );
    const mGpuB = makeManifest(
      "gpu-b",
      "gpu",
      [makeRef("midGpu")],
      [makeRef("outGpu", true)],
      [],
      ["gpu-a"],
    );
    const dag = buildAndValidateDag([mGpuB, mGpuA], "test");
    const registry = new ResourceRegistry();
    for (const r of dag.resources) registry.register(r);

    const events: string[] = [];
    const gpuFramework: GpuFrameworkService = {
      profile: "webgpu",
      compileFromBindingManifest: () => null,
      beginGpuIsland: vi.fn(() => {
        events.push("beginIsland");
      }),
      endGpuIsland: vi.fn(async () => {
        events.push("endIsland");
      }),
      clearGpuResources: vi.fn(),
      dispose: () => {},
    };

    const staging = new Map<string, unknown>();
    const genA: Generator = {
      manifest: mGpuA,
      init() {},
      run() {
        events.push("run:gpu-a");
        staging.set("midGpu", new Float32Array([1]));
        return 0;
      },
      dispose() {},
    };
    const genB: Generator = {
      manifest: mGpuB,
      init() {},
      run() {
        events.push("run:gpu-b");
        staging.set("outGpu", new Float32Array([2]));
        return 0;
      },
      dispose() {},
    };

    await executeReplaySubgraph({
      dag,
      generators: new Map([
        ["gpu-a", genA],
        ["gpu-b", genB],
      ]),
      registry,
      dirtyTriggers: new Set(["year"]),
      stagingOverlay: staging,
      gpuFramework,
    });

    expect(events).toEqual([
      "beginIsland",
      "run:gpu-a",
      "run:gpu-b",
      "endIsland",
    ]);
    expect(gpuFramework.beginGpuIsland).toHaveBeenCalledTimes(1);
    expect(gpuFramework.endGpuIsland).toHaveBeenCalledTimes(1);
  });

  it("shares a single GPUCommandEncoder across beginGpuIsland -> endGpuIsland in WebGPU framework", async () => {
    const submit = vi.fn();
    const finish = vi.fn(() => ({ cmd: 1 }));
    const createCommandEncoder = vi.fn(() => ({ finish }));
    const mockDevice = {
      createCommandEncoder,
      queue: { submit, writeBuffer: vi.fn() },
    } as unknown as GPUDevice;

    const fw = createWebGpuFramework("production", { device: mockDevice });
    fw.beginGpuIsland?.();
    const enc1 = fw.getActiveCommandEncoder?.();
    const enc2 = fw.getActiveCommandEncoder?.();
    expect(enc1).toBeTruthy();
    expect(enc1).toBe(enc2);
    await fw.endGpuIsland?.();

    expect(createCommandEncoder).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(fw.getActiveCommandEncoder?.()).toBeNull();
    fw.dispose();
  });
});
