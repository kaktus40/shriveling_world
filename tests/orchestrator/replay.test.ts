/**
 * @module tests/orchestrator/replay.test
 * RED/GREEN tests for L3-REPLAY (REQ-ORCH-004, REQ-ORCH-005, REQ-ORCH-007,
 * REQ-ORCH-008, REQ-ORCH-009): 10-frame coalescing, single in-flight GPU gate,
 * minimal dirty-subgraph replay, atomic staged publication, and view-only isolation.
 */

import { describe, expect, it, vi } from "vitest";
import type {
  CoreEvent,
  Generator,
  GeneratorManifest,
} from "../../src/contracts/index.js";
import { buildAndValidateDag } from "../../src/core/orchestrator/dag.js";
import {
  executeReplaySubgraph,
  ReplayScheduler,
} from "../../src/core/orchestrator/replay.js";
import { ResourceRegistry } from "../../src/core/orchestrator/resource-registry.js";

function makeManifest(
  id: string,
  inputs: GeneratorManifest["inputs"],
  outputs: GeneratorManifest["outputs"],
  triggers: string[],
  dependencies: string[] = [],
): GeneratorManifest {
  return {
    id,
    version: "1.0.0",
    kind: "cpu",
    ownerModule: `src/compute/generators/${id}/index.ts`,
    inputs,
    outputs,
    dependencies,
    bindings: [],
    scopes: [outputs[0]?.scope ?? "on-demand"],
    sizePolicy: { mode: "derived", owner: "orchestrator" },
    numeric: { units: "none", precision: "f32" },
    triggers,
    validation: [{ kind: "finite", target: outputs[0]?.name ?? "out" }],
  };
}

function makeRef(name: string, publish = false) {
  return {
    name,
    type: "Float32Array",
    scope: "on-demand" as const,
    lifetime: "persistent" as const,
    location: "cpu" as const,
    optional: false,
    publish,
  };
}

describe("REQ-ORCH-004: minimal dirty-subgraph replay in topological order", () => {
  it("executes only dirty subgraph in topological order and runs multi-input join nodes once", async () => {
    const mRoot = makeManifest(
      "gen-root",
      [],
      [makeRef("rootOut")],
      ["dataset"],
    );
    const mA = makeManifest(
      "gen-a",
      [makeRef("rootOut")],
      [makeRef("outA")],
      ["year"],
      ["gen-root"],
    );
    const mB = makeManifest(
      "gen-b",
      [makeRef("rootOut")],
      [makeRef("outB")],
      ["year"],
      ["gen-root"],
    );
    const mC = makeManifest(
      "gen-c",
      [makeRef("rootOut")],
      [makeRef("outC")],
      ["extrusion"],
      ["gen-root"],
    );
    const mD = makeManifest(
      "gen-d",
      [makeRef("outA"), makeRef("outB")],
      [makeRef("outD", true)],
      [],
      ["gen-a", "gen-b"],
    );

    const dag = buildAndValidateDag([mD, mB, mC, mA, mRoot], "test");
    const registry = new ResourceRegistry();
    for (const r of dag.resources) {
      registry.register(r);
    }

    const runs: string[] = [];
    const generators = new Map<string, Generator>();
    for (const id of dag.orderedIds) {
      const manifest = dag.manifestsById.get(id) as GeneratorManifest;
      generators.set(id, {
        manifest,
        init() {},
        run() {
          runs.push(id);
          return 1;
        },
        dispose() {},
      });
    }

    const result = await executeReplaySubgraph({
      dag,
      generators,
      registry,
      dirtyTriggers: new Set(["year"]),
      produceOutputs: (id) => {
        const manifest = dag.manifestsById.get(id);
        return new Map(
          (manifest?.outputs ?? []).map((o) => [o.name, new Float32Array([1])]),
        );
      },
    });

    expect(result.executedGenerators).toEqual(["gen-a", "gen-b", "gen-d"]);
    expect(runs).toEqual(["gen-a", "gen-b", "gen-d"]);
    expect(runs).not.toContain("gen-c");
  });
});

describe("REQ-ORCH-005: 10-frame coalescing and single in-flight GPU replay gate", () => {
  it("coalesces rapid bursts over 10 frames with latest values winning and never overlaps in-flight replays", async () => {
    const executedTriggers: string[][] = [];
    let resolveInFlight: () => void = () => {};

    const scheduler = new ReplayScheduler({
      coalesceFrames: 10,
      onReplay: async (triggers) => {
        executedTriggers.push([...triggers].sort());
        if (executedTriggers.length === 1) {
          await new Promise<void>((resolve) => {
            resolveInFlight = resolve;
          });
        }
      },
    });

    scheduler.markDirty(["year"]);
    scheduler.markDirty(["projection"]);
    for (let f = 0; f < 9; f += 1) {
      await scheduler.tickFrame();
      expect(executedTriggers).toHaveLength(0);
    }

    // 10th frame starts replay #1 (which stays in-flight)
    const firstTick = scheduler.tickFrame();
    expect(executedTriggers).toEqual([["projection", "year"]]);

    // While #1 is in-flight, another burst arrives and reaches 10 frames
    scheduler.markDirty(["kSelectedNeighbor"]);
    for (let f = 0; f < 10; f += 1) {
      await scheduler.tickFrame();
    }
    // Must NOT start replay #2 while #1 is still in-flight
    expect(executedTriggers).toHaveLength(1);

    // Complete replay #1 -> pending coalesced replay #2 runs
    resolveInFlight();
    await firstTick;
    await scheduler.flush();
    expect(executedTriggers).toEqual([
      ["projection", "year"],
      ["kSelectedNeighbor"],
    ]);
  });
});

describe("REQ-ORCH-007 & REQ-ORCH-008: staged atomic publication and rollback", () => {
  it("preserves unchanged handles and discards staged outputs on mid-replay failure", async () => {
    const mRoot = makeManifest(
      "step-root",
      [],
      [makeRef("rootOut")],
      ["dataset"],
    );
    const mA = makeManifest(
      "step-a",
      [makeRef("rootOut")],
      [makeRef("outA", true)],
      ["year"],
      ["step-root"],
    );
    const mB = makeManifest(
      "step-b",
      [makeRef("outA")],
      [makeRef("outB", true)],
      [],
      ["step-a"],
    );
    const mUnchanged = makeManifest(
      "step-u",
      [makeRef("rootOut")],
      [makeRef("outU", true)],
      ["extrusion"],
      ["step-root"],
    );

    const dag = buildAndValidateDag([mA, mB, mUnchanged, mRoot], "test");
    const registry = new ResourceRegistry();
    for (const r of dag.resources) {
      registry.register(r);
    }

    // Initial publication of outA and outU
    registry.publish("outA", new Float32Array([10]));
    registry.publish("outU", new Float32Array([99]));
    const beforeHandles = registry.getPublishedHandles();
    expect(beforeHandles.outA.version).toBe(1);
    expect(beforeHandles.outU.version).toBe(1);

    let failStepB = true;
    const generators = new Map<string, Generator>();
    for (const id of dag.orderedIds) {
      const manifest = dag.manifestsById.get(id) as GeneratorManifest;
      generators.set(id, {
        manifest,
        init() {},
        run() {
          if (id === "step-b" && failStepB) {
            throw new Error("GPU dispatch failed");
          }
          return 1;
        },
        dispose() {},
      });
    }

    await expect(
      executeReplaySubgraph({
        dag,
        generators,
        registry,
        dirtyTriggers: new Set(["year"]),
        produceOutputs: (id) => {
          const manifest = dag.manifestsById.get(id);
          return new Map(
            (manifest?.outputs ?? []).map((o) => [
              o.name,
              new Float32Array([20]),
            ]),
          );
        },
      }),
    ).rejects.toThrow("GPU dispatch failed");

    // Atomic rollback: outA must remain at version 1 with payload [10], outB at 0
    expect(registry.getPublishedHandles().outA.version).toBe(1);
    expect((registry.getPayload("outA") as Float32Array)[0]).toBe(10);
    expect(registry.getPublishedHandles().outB.version).toBe(0);

    // Retry with step-b succeeding: outA & outB increment, outU stays at version 1
    failStepB = false;
    await executeReplaySubgraph({
      dag,
      generators,
      registry,
      dirtyTriggers: new Set(["year"]),
      produceOutputs: (id) => {
        const manifest = dag.manifestsById.get(id);
        return new Map(
          (manifest?.outputs ?? []).map((o) => [
            o.name,
            new Float32Array([30]),
          ]),
        );
      },
    });
    const afterHandles = registry.getPublishedHandles();
    expect(afterHandles.outA.version).toBe(2);
    expect(afterHandles.outB.version).toBe(1);
    expect(afterHandles.outU.version).toBe(1);
  });
});

describe("REQ-ORCH-009: view-only interaction isolation", () => {
  it("does not schedule or execute any scientific replay on view-only updates", async () => {
    const onReplay = vi.fn();
    const scheduler = new ReplayScheduler({
      coalesceFrames: 10,
      onReplay,
    });
    const events: CoreEvent[] = [];
    void events;

    // Simulate view-only interaction: no dirty triggers marked
    for (let i = 0; i < 15; i += 1) {
      await scheduler.tickFrame();
    }
    expect(onReplay).not.toHaveBeenCalled();
  });

  it("isolates view-only CoreOrchestrator calls while coalescing year changes over 10 frames", async () => {
    const runFn = vi.fn(() => 1);
    const m = makeManifest("cone-gen", [], [makeRef("cones", true)], ["year"]);
    const gen: Generator = {
      manifest: m,
      init() {},
      run: runFn,
      dispose() {},
    };
    const dag = buildAndValidateDag([m], "test");
    const registry = new ResourceRegistry();
    for (const r of dag.resources) registry.register(r);

    const { CoreOrchestrator } = await import(
      "../../src/core/orchestrator/orchestrator.js"
    );
    const { createGpuFrameworkService } = await import(
      "../../src/compute/gpuFramework/index.js"
    );

    const orch = new CoreOrchestrator({
      profile: "webgpu",
      mode: "test",
      registry,
      gpuFramework: createGpuFrameworkService("webgpu", "test"),
      generators: [gen],
      dag,
    });

    orch.updateSceneParams({ coneVisible: false });
    orch.selectCity(0 as never);
    for (let i = 0; i < 12; i += 1) {
      await orch.tickFrame();
    }
    expect(runFn).not.toHaveBeenCalled();

    orch.setActiveYear(2020);
    for (let i = 0; i < 10; i += 1) {
      await orch.tickFrame();
    }
    expect(runFn).toHaveBeenCalledTimes(1);
    await orch.dispose();
  });
});

describe("REQ-ORCH-013: variantGroup radio-group selection and secondary-output replay", () => {
  it("skips paused variant generators unless a secondary non-discriminated output is required downstream", async () => {
    const res = (name: string) => ({
      name,
      type: "Float32Array",
      scope: "on-demand" as const,
      lifetime: "persistent" as const,
      location: "shared" as const,
      optional: false,
      publish: true,
    });
    const mO7: GeneratorManifest = {
      ...makeManifest("var-o7", [], [res("tCones")], ["year"]),
      variantGroup: {
        group: "cone-intersections",
        discriminant: "tCones",
        label: "O7",
        default: true,
      },
    };
    const mExh: GeneratorManifest = {
      ...makeManifest(
        "var-exhaustive",
        [],
        [res("tCones"), res("extraStats")],
        ["year"],
      ),
      variantGroup: {
        group: "cone-intersections",
        discriminant: "tCones",
        label: "Exhaustive",
        default: false,
      },
    };
    const mConsumer = makeManifest(
      "consumer-a",
      [res("tCones")],
      [res("finalMesh")],
      ["year"],
      ["var-o7", "var-exhaustive"],
    );
    const mStatsConsumer = makeManifest(
      "consumer-stats",
      [res("extraStats")],
      [res("statsOut")],
      ["year"],
      ["var-exhaustive"],
    );

    // 1. Without consumer-stats: paused var-exhaustive is skipped
    const dag1 = buildAndValidateDag([mO7, mExh, mConsumer], "test");
    const reg1 = new ResourceRegistry();
    for (const r of dag1.resources) reg1.register(r);
    const gens1 = new Map<string, Generator>();
    for (const id of dag1.orderedIds) {
      gens1.set(id, {
        manifest: dag1.manifestsById.get(id) as GeneratorManifest,
        init() {},
        run() {
          return 1;
        },
        dispose() {},
      });
    }
    const res1 = await executeReplaySubgraph({
      dag: dag1,
      generators: gens1,
      registry: reg1,
      dirtyTriggers: new Set(["year"]),
      produceOutputs: (id) =>
        new Map([[id === "consumer-a" ? "finalMesh" : "tCones", id]]),
    });
    expect(res1.executedGenerators).toEqual(["var-o7", "consumer-a"]);

    // 2. With consumer-stats: paused var-exhaustive runs for extraStats, but var-o7 wins tCones
    const dag2 = buildAndValidateDag(
      [mO7, mExh, mConsumer, mStatsConsumer],
      "test",
    );
    const reg2 = new ResourceRegistry();
    for (const r of dag2.resources) reg2.register(r);
    const gens2 = new Map<string, Generator>();
    for (const id of dag2.orderedIds) {
      gens2.set(id, {
        manifest: dag2.manifestsById.get(id) as GeneratorManifest,
        init() {},
        run() {
          return 1;
        },
        dispose() {},
      });
    }
    const res2 = await executeReplaySubgraph({
      dag: dag2,
      generators: gens2,
      registry: reg2,
      dirtyTriggers: new Set(["year"]),
      produceOutputs: (id) => {
        if (id === "var-o7") return new Map([["tCones", "from-o7"]]);
        if (id === "var-exhaustive")
          return new Map([
            ["tCones", "from-exh"],
            ["extraStats", "stats-ok"],
          ]);
        if (id === "consumer-a") return new Map([["finalMesh", "mesh"]]);
        return new Map([["statsOut", "done"]]);
      },
    });
    expect(res2.executedGenerators).toContain("var-exhaustive");
    expect(res2.executedGenerators).toContain("var-o7");
    expect(reg2.getPayload("tCones")).toBe("from-o7");
    expect(reg2.getPayload("extraStats")).toBe("stats-ok");

    // 3. Orchestrator selectVariant switches active generator and triggers replay
    const { CoreOrchestrator } = await import(
      "../../src/core/orchestrator/orchestrator.js"
    );
    const { createGpuFrameworkService } = await import(
      "../../src/compute/gpuFramework/index.js"
    );
    const orch = new CoreOrchestrator({
      profile: "webgpu",
      mode: "test",
      registry: reg1,
      gpuFramework: createGpuFrameworkService("webgpu", "test"),
      generators: [...gens1.values()],
      dag: dag1,
    });
    expect(orch.getVariantGroups()[0]?.activeGeneratorId).toBe("var-o7");
    orch.selectVariant("cone-intersections", "var-exhaustive");
    expect(orch.getVariantGroups()[0]?.activeGeneratorId).toBe(
      "var-exhaustive",
    );
    await orch.dispose();
  });
});
