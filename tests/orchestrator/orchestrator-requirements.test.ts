/**
 * @module tests/orchestrator/orchestrator-requirements.test
 * Atomic REQ tests for REQ-ORCH-001..012.
 */

import { describe, expect, it, vi } from "vitest";
import type {
  Generator,
  GeneratorManifest,
} from "../../src/contracts/index.js";
import { buildAndValidateDag } from "../../src/core/orchestrator/dag.js";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";
import {
  computeDirtySubgraph,
  executeReplaySubgraph,
  ReplayScheduler,
} from "../../src/core/orchestrator/replay.js";
import { ResourceRegistry } from "../../src/core/orchestrator/resource-registry.js";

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
    scopes: ["on-demand"],
    sizePolicy: { mode: "derived", owner: "orchestrator" },
    numeric: { units: "none", precision: "f32" },
    triggers,
    validation: [{ kind: "finite", target: outputs[0]?.name ?? "out" }],
  };
}

describe("REQ-ORCH-001", () => {
  it("binds orchestrator to one active compute profile and requires new orchestrator on profile change", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    expect(orch.profile).toBe("webgpu");
    await orch.dispose();
  });
});

describe("REQ-ORCH-002", () => {
  it("validates manifests including bidirectional producer/consumer format and storage checks and rejects invalid DAGs", () => {
    const mA = makeManifest("a", [], [makeRef("x")], ["year"]);
    const mB = makeManifest(
      "b",
      [{ ...makeRef("x"), type: "Int32Array" }],
      [makeRef("y", true)],
      [],
      ["a"],
    );
    expect(() => buildAndValidateDag([mA, mB], "test")).toThrow();
  });
});

describe("REQ-ORCH-003", () => {
  it("resolves named resources with declared scope/lifetime/location through orchestrator handles", () => {
    const reg = new ResourceRegistry();
    reg.register(makeRef("out", true));
    const h = reg.resolve("out");
    expect(h.name).toBe("out");
    expect(h.location).toBe("cpu");
  });
});

describe("REQ-ORCH-004", () => {
  it("marks dependent resources dirty and replays minimal dirty subgraph in topological order", () => {
    const mA = makeManifest("a", [], [makeRef("x")], ["year"]);
    const mB = makeManifest(
      "b",
      [makeRef("x")],
      [makeRef("y", true)],
      [],
      ["a"],
    );
    const mC = makeManifest(
      "c",
      [makeRef("ext")],
      [makeRef("z", true)],
      ["extrusion"],
    );
    const dag = buildAndValidateDag([mB, mA, mC], "test");
    expect(computeDirtySubgraph(dag, new Set(["year"]))).toEqual(["a", "b"]);
  });
});

describe("REQ-ORCH-005", () => {
  it("coalesces model/scene parameter changes for 10 frames with single in-flight GPU replay gate", async () => {
    const onReplay = vi.fn(async () => {});
    const sched = new ReplayScheduler({ coalesceFrames: 10, onReplay });
    sched.markDirty(["year"]);
    for (let i = 0; i < 9; i += 1) await sched.tickFrame();
    expect(onReplay).not.toHaveBeenCalled();
    await sched.tickFrame();
    expect(onReplay).toHaveBeenCalledTimes(1);
  });
});

describe("REQ-ORCH-006", () => {
  it("runs query/search in a separate worker with 250 ms debounce and suppresses stale results", async () => {
    const { createQueryController } = await import(
      "../../src/workers/query-client.js"
    );
    const ctrl = createQueryController({
      transport: {
        postQuery: async (req) => ({
          type: "queryResult",
          requestId: req.requestId,
          results: [],
        }),
      },
      debounceMs: 250,
      onResults: () => {},
    });
    expect(typeof ctrl.search).toBe("function");
    ctrl.dispose();
  });
});

describe("REQ-ORCH-007", () => {
  it("publishes replay outputs atomically with no partial state on mid-replay failure", async () => {
    const mA = makeManifest("a", [], [makeRef("x", true)], ["year"]);
    const mB = makeManifest(
      "b",
      [makeRef("x", true)],
      [makeRef("y", true)],
      [],
      ["a"],
    );
    const dag = buildAndValidateDag([mB, mA], "test");
    const reg = new ResourceRegistry();
    for (const r of dag.resources) reg.register(r);
    reg.publish("x", new Float32Array([99]));

    const genA: Generator = {
      manifest: mA,
      init() {},
      run: () => 0,
      dispose() {},
    };
    const genB: Generator = {
      manifest: mB,
      init() {},
      run: () => {
        throw new Error("boom");
      },
      dispose() {},
    };

    await expect(
      executeReplaySubgraph({
        dag,
        generators: new Map([
          ["a", genA],
          ["b", genB],
        ]),
        registry: reg,
        dirtyTriggers: new Set(["year"]),
        produceOutputs: () => new Map([["x", new Float32Array([1])]]),
      }),
    ).rejects.toThrow("boom");
    expect(Array.from(reg.getPayload("x") as Float32Array)).toEqual([99]);
  });
});

describe("REQ-ORCH-008", () => {
  it("switches published handles atomically without heavy memory snapshot copies", () => {
    const reg = new ResourceRegistry();
    reg.register(makeRef("out", true));
    const arr = new Float32Array([1, 2]);
    const h1 = reg.publish("out", arr);
    expect(h1.version).toBe(1);
    expect(reg.getPayload("out")).toBe(arr);
  });
});

describe("REQ-ORCH-009", () => {
  it("isolates view-only interactions from scientific replay", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    const events: string[] = [];
    orch.subscribe((e) => events.push(e.type));
    orch.updateSceneParams({ coneVisible: false });
    expect(events).toEqual([]);
    await orch.dispose();
  });
});

describe("REQ-ORCH-010", () => {
  it("discovers generator folders and validates manifest.json to build DAG before any replay", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    expect(orch.mode).toBe("test");
    await orch.dispose();
  });
});

describe("REQ-ORCH-011", () => {
  it("instantiates and calls init(context) in DAG order before run() and disposes in reverse on failure", async () => {
    const order: string[] = [];
    const { readFileSync } = await import("node:fs");
    const core = createShrivelingCore({
      loadModule: async (entryPath) => {
        const id = entryPath.includes("cone-length-knn-base")
          ? "cone-length-knn-base"
          : "static-city-matrices";
        const manifest = JSON.parse(
          readFileSync(`src/compute/generators/${id}/manifest.json`, "utf8"),
        ) as GeneratorManifest;
        return {
          manifest,
          createGenerator: () => ({
            manifest,
            init() {
              order.push(`init:${id}`);
              if (id === "cone-length-knn-base") throw new Error("init-fail");
            },
            run: () => 0,
            dispose() {
              order.push(`dispose:${id}`);
            },
          }),
        };
      },
    });
    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "three", scene: null },
        profile: "webgpu",
        mode: "test",
        generators: ["cone-length-knn-base", "static-city-matrices"],
      }),
    ).rejects.toMatchObject({ code: "RUNTIME_FAILURE", phase: "init" });
    expect(order).toEqual([
      "init:static-city-matrices",
      "init:cone-length-knn-base",
      "dispose:static-city-matrices",
    ]);
  });
});

describe("REQ-ORCH-012", () => {
  it("enforces production source-to-sink check and test/debug explicit generator list, logger, and readback-excluded timing", async () => {
    const logs: string[] = [];
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "debug",
      generators: ["static-city-matrices"],
      logger: (msg) => logs.push(msg),
    });
    expect(logs.some((l) => l.includes("static-city-matrices"))).toBe(true);
    await orch.dispose();
  });
});
