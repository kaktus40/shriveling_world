/**
 * @module tests/orchestrator/generator-run.test
 * RED/GREEN tests verifying that every generator implements `run()` to read
 * inputs via `GeneratorContext` and publish/stage its declared outputs through
 * `CoreOrchestrator` and `executeReplaySubgraph`.
 */

import { describe, expect, it } from "vitest";
import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../src/contracts/index.js";
import { buildAndValidateDag } from "../../src/core/orchestrator/dag.js";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";
import { executeReplaySubgraph } from "../../src/core/orchestrator/replay.js";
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
    scopes: [outputs[0]?.scope ?? "on-demand"],
    sizePolicy: { mode: "derived", owner: "orchestrator" },
    numeric: { units: "none", precision: "f32" },
    triggers,
    validation: [{ kind: "finite", target: outputs[0]?.name ?? "out" }],
  };
}

describe("Generator run() output publication via GeneratorContext", () => {
  it("stages outputs via ctx.setOutput and feeds downstream ctx.getInputPayload atomically", async () => {
    const mA = makeManifest("gen-a", [], [makeRef("outA")], ["year"]);
    const mB = makeManifest(
      "gen-b",
      [makeRef("outA")],
      [makeRef("outB", true)],
      [],
      ["gen-a"],
    );

    const dag = buildAndValidateDag([mB, mA], "test");
    const registry = new ResourceRegistry();
    for (const r of dag.resources) {
      registry.register(r);
    }

    const staging = new Map<string, unknown>();
    const makeCtx = (manifest: GeneratorManifest): GeneratorContext => ({
      profile: "webgl2",
      mode: "test",
      manifest,
      gpuFramework: {
        profile: "webgl2",
        compileFromBindingManifest: () => null,
        dispose: () => {},
      },
      getResource: (name) => registry.resolve(name),
      getInputPayload: <T = unknown>(name: string) =>
        (staging.has(name) ? staging.get(name) : registry.getPayload(name)) as
          | T
          | undefined,
      setOutput: (name, payload) => {
        staging.set(name, payload);
      },
    });

    let ctxA: GeneratorContext | null = null;
    const genA: Generator = {
      manifest: mA,
      init(c) {
        ctxA = c;
      },
      run() {
        ctxA?.setOutput?.("outA", new Float32Array([2, 3]));
        return 0;
      },
      dispose() {},
    };

    let ctxB: GeneratorContext | null = null;
    const genB: Generator = {
      manifest: mB,
      init(c) {
        ctxB = c;
      },
      run() {
        const a = ctxB?.getInputPayload?.<Float32Array>("outA");
        expect(a).toBeInstanceOf(Float32Array);
        ctxB?.setOutput?.(
          "outB",
          new Float32Array([(a?.[0] ?? 0) * 10, (a?.[1] ?? 0) * 10]),
        );
        return 0;
      },
      dispose() {},
    };

    await genA.init(makeCtx(mA));
    await genB.init(makeCtx(mB));

    const result = await executeReplaySubgraph({
      dag,
      generators: new Map([
        ["gen-a", genA],
        ["gen-b", genB],
      ]),
      registry,
      dirtyTriggers: new Set(["year"]),
      stagingOverlay: staging,
    });

    expect(result.executedGenerators).toEqual(["gen-a", "gen-b"]);
    expect(result.publishedResources).toEqual(["outA", "outB"]);
    expect(Array.from(registry.getPayload("outB") as Float32Array)).toEqual([
      20, 30,
    ]);
  });

  it("executes static-city-matrices.run() through CoreOrchestrator to populate cityNedToEcef", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgl2",
      mode: "test",
      generators: ["static-city-matrices"],
    });

    const lonLat = new Float32Array([0, 0, Math.PI / 2, 0]);
    orch.setResourcePayload?.("cityLonLatRadians", lonLat);
    await orch.runGenerator?.("static-city-matrices");

    const nedToEcef = orch.getResourcePayload?.<Float64Array>("cityNedToEcef");
    expect(nedToEcef).toBeInstanceOf(Float64Array);
    expect(nedToEcef?.length).toBe(2 * 16);

    await orch.dispose();
  });

  it("chains static-city-matrices -> cone-length-knn-base -> knn-topology-regroup via runGenerator and runs all 33 generators cleanly", async () => {
    const { readdirSync } = await import("node:fs");
    const allIds = readdirSync("src/compute/generators").sort();
    expect(allIds.length).toBe(33);

    const mockDevice = {
      createShaderModule: () => ({}),
      createComputePipeline: () => ({
        getBindGroupLayout: () => ({}),
      }),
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
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: allIds,
    });

    // Run every generator with unseeded inputs -> none should throw
    for (const id of allIds) {
      await orch.runGenerator?.(id);
    }

    // Seed 3 cities and run a 3-stage chain through CoreOrchestrator
    const lonLat = new Float32Array([0, 0, 0.1, 0, 0.2, 0.1]);
    orch.setResourcePayload?.("cityLonLatRadians", lonLat);
    orch.setParameter?.("coneSectorCount", 36);
    await orch.runGenerator?.("static-city-matrices");
    await orch.runGenerator?.("cone-length-knn-base");
    await orch.runGenerator?.("knn-topology-regroup");

    const knnSelected = orch.getResourcePayload?.<Int32Array>(
      "knnSelectedBySector",
    );
    expect(knnSelected).toBeInstanceOf(Int32Array);
    expect((knnSelected?.length ?? 0) > 0).toBe(true);

    await orch.dispose();
  });
});
