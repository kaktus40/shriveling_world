/**
 * L3 TDD tests for coalesced minimal-subgraph replay and atomic publication.
 * Uses fake generators implementing init(context)/run()/dispose() with no
 * runtime parameters on run/dispose.
 */
import { describe, expect, it } from "vitest";
import type { GeneratorManifest } from "../../src/contracts/manifest";
import type {
  Generator,
  GeneratorContext,
} from "../../src/core/orchestrator/generator";
import { Orchestrator } from "../../src/core/orchestrator/orchestrator";

function gen(
  id: string,
  inputs: string[],
  outputs: string[],
): GeneratorManifest {
  return {
    id,
    version: "1.0.0",
    kind: "gpu",
    ownerModule: `src/compute/generators/${id}.ts`,
    inputs: inputs.map((name) => ({
      name,
      type: "f32[]",
      scope: "dataset",
      lifetime: "persistent",
      location: "gpu",
      optional: false,
      publish: false,
    })),
    outputs: outputs.map((name) => ({
      name,
      type: "f32[]",
      scope: "dataset",
      lifetime: "persistent",
      location: "gpu",
      optional: false,
      publish: true,
    })),
    dependencies: [],
    bindings: [],
    scopes: ["dataset"],
    sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
    numeric: {
      units: "m",
      precision: "f32",
      toleranceClass: "1e-5",
      tieBreak: ["cityIndex"],
    },
    triggers: ["dataset.source"],
    validation: ["finite"],
  };
}

interface FakeOptions {
  onRun?: (context: GeneratorContext) => void;
  onInit?: (context: GeneratorContext) => void;
  onDispose?: () => void;
  output?: Record<string, unknown> | (() => Record<string, unknown>);
  failOnce?: boolean;
  failWhen?: () => boolean;
}

function fakeGenerator(options: FakeOptions = {}): Generator {
  let context: GeneratorContext | undefined;
  let failed = false;
  return {
    init(ctx) {
      context = ctx;
      options.onInit?.(ctx);
    },
    run() {
      options.onRun?.(context as GeneratorContext);
      if (options.failWhen?.()) {
        throw new Error("forced generator failure");
      }
      if (options.failOnce && !failed) {
        failed = true;
        throw new Error("forced generator failure");
      }
      const output =
        typeof options.output === "function"
          ? options.output()
          : options.output;
      for (const [name, handle] of Object.entries(output ?? {})) {
        (context as GeneratorContext).emitOutput(name, handle);
      }
    },
    dispose() {
      options.onDispose?.();
    },
  };
}

function chainOrchestrator(
  options: { outputs?: Record<string, unknown>; failOn?: string } = {},
) {
  const manifests = [
    gen("a", ["root"], ["a_out"]),
    gen("b", ["a_out"], ["b_out"]),
    gen("c", ["other"], ["c_out"]),
  ];
  const runs: string[] = [];
  const contexts: GeneratorContext[] = [];
  const generators = new Map<string, Generator>();
  for (const m of manifests) {
    generators.set(
      m.id,
      fakeGenerator({
        onInit: (ctx) => contexts.push(ctx),
        onRun: () => runs.push(m.id),
        output: options.outputs,
        failOnce: options.failOn === m.id,
      }),
    );
  }
  return {
    orch: new Orchestrator({ profile: "webgpu", manifests, generators }),
    runs,
    contexts,
  };
}

describe("REQ-ORCH-004 minimal dirty-subgraph replay", () => {
  it("T-REQ-ORCH-004-U02 executes only affected generators in topological order", async () => {
    const { orch, runs, contexts } = chainOrchestrator();
    const result = await orch.scheduleReplay("dataset.source", ["root"]);
    expect(result.executed).toEqual(["a", "b"]);
    expect(runs).toEqual(["a", "b"]);
    expect(contexts).toHaveLength(3);
    expect(contexts[0].profile).toBe("webgpu");
    orch.dispose();
  });

  it("T-REQ-ORCH-004-U03 no generator runs when no dirty resources are provided", async () => {
    const { orch, runs } = chainOrchestrator();
    const result = await orch.scheduleReplay("none", []);
    expect(result.executed).toEqual([]);
    expect(runs).toEqual([]);
    orch.dispose();
  });
});

describe("REQ-ORCH-005 10-frame coalescing", () => {
  it("T-REQ-ORCH-005-U02 coalesces rapid changes into one replay with latest params", async () => {
    let frame = 0;
    const { orch, runs } = chainOrchestrator();
    orch.queueReplay("year", ["root"], { year: 2000 });
    frame += 3;
    orch.queueReplay("year", ["root"], { year: 2001 });
    frame += 4;
    orch.queueReplay("year", ["root"], { year: 2005 });
    expect(runs).toEqual([]);
    expect(await orch.tick(frame)).toBeNull();
    frame += 3;
    const result = await orch.tick(frame);
    expect(result?.executed).toEqual(["a", "b"]);
    expect(runs).toEqual(["a", "b"]);
    expect(orch.lastAppliedParams).toEqual({ year: 2005 });
    orch.dispose();
  });
});

describe("REQ-ORCH-007 atomic publication on failure", () => {
  it("T-REQ-ORCH-007-U02 discards staging and preserves previous outputs on mid-replay failure", async () => {
    const h1 = { handle: "a1" as never };
    const h2 = { handle: "a2" as never };
    const b1 = { handle: "b1" as never };
    let outputA: Record<string, unknown> = { a_out: h1 };
    let failB = false;
    const orch = new Orchestrator({
      profile: "webgpu",
      manifests: [
        gen("a", ["root"], ["a_out"]),
        gen("b", ["a_out"], ["b_out"]),
      ],
      generators: new Map([
        ["a", fakeGenerator({ output: () => outputA })],
        [
          "b",
          fakeGenerator({
            output: () => ({ b_out: b1 }),
            failWhen: () => failB,
          }),
        ],
      ]),
    });
    const ok = await orch.scheduleReplay("dataset.source", ["root"]);
    expect(ok.published).toBe(true);
    expect(orch.resources.published.get("a_out")).toBe(h1);
    expect(orch.resources.published.get("b_out")).toBe(b1);
    const publicationBefore = orch.resources.publicationId;

    outputA = { a_out: h2 };
    failB = true;
    const failed = await orch.scheduleReplay("year", ["root"]);
    expect(failed.published).toBe(false);
    expect(failed.executed).toEqual([]);
    expect(failed.publicationId).toBe(publicationBefore);
    expect(orch.lastError?.code).toBe("RUNTIME_FAILURE");
    expect(orch.resources.publicationId).toBe(publicationBefore);
    expect(orch.resources.published.get("a_out")).toBe(h1);
    expect(orch.resources.published.get("b_out")).toBe(b1);
    orch.dispose();
  });
});

describe("REQ-ORCH-008 no memory snapshot copy", () => {
  it("T-REQ-ORCH-008-U02 swaps only changed handles within one atomic publication", async () => {
    const h1 = { id: 1 } as never;
    const h2 = { id: 2 } as never;
    const cHandle = { id: 99 } as never;
    const manifests = [
      gen("a", ["root"], ["a_out"]),
      gen("b", ["a_out"], ["b_out"]),
      gen("c", ["other"], ["c_out"]),
    ];
    const orch = new Orchestrator({
      profile: "webgpu",
      manifests,
      generators: new Map([
        ["a", fakeGenerator({ output: { a_out: h1 } })],
        ["b", fakeGenerator({ output: { b_out: h2 } })],
        ["c", fakeGenerator({ output: { c_out: cHandle } })],
      ]),
    });

    const first = await orch.scheduleReplay("dataset.source", [
      "root",
      "other",
    ]);
    expect(first.executed).toEqual(["a", "b", "c"]);
    expect(orch.resources.publicationId).toBe(1);
    const second = await orch.scheduleReplay("year", ["root"]);
    expect(second.executed).toEqual(["a", "b"]);
    expect(orch.resources.publicationId).toBe(2);
    expect(orch.resources.published.get("c_out")).toBe(cHandle);
    orch.dispose();
  });
});

describe("REQ-ORCH-009 view-only interactions", () => {
  it("T-REQ-ORCH-009-U02 selection/focus/visibility/camera trigger zero replays", async () => {
    const { orch, runs } = chainOrchestrator();
    orch.notifyViewInteraction("selection");
    orch.notifyViewInteraction("focus");
    orch.notifyViewInteraction("visibility");
    orch.notifyViewInteraction("camera");
    expect(orch.viewInteractionCount).toBe(4);
    expect(await orch.tick(100)).toBeNull();
    expect(runs).toEqual([]);
    orch.dispose();
  });
});

describe("REQ-ORCH-005 scheduler edge cases", () => {
  it("T-REQ-ORCH-005-U03 flush executes pending work before window elapses", async () => {
    const frame = 0;
    const { orch, runs } = chainOrchestrator();
    orch.queueReplay("year", ["root"], { year: 2004 });
    const flushed = orch.scheduler.flush();
    expect(flushed?.params).toEqual({ year: 2004 });
    expect(await orch.tick(frame)).toBeNull();
    expect(runs).toEqual([]);
    orch.dispose();
  });

  it("T-REQ-ORCH-005-U04 cancel drops pending work", async () => {
    const { orch, runs } = chainOrchestrator();
    orch.queueReplay("year", ["root"], { year: 2010 });
    orch.scheduler.cancel();
    expect(await orch.tick(50)).toBeNull();
    expect(runs).toEqual([]);
    orch.dispose();
  });
});

describe("REQ-ORCH-004 generator context and factory wiring", () => {
  it("T-REQ-ORCH-004-U04 injects profile services and rejects emitOutput outside replay", async () => {
    const gpuCompute = { profile: "webgl2" as const, readbackAllowed: false };
    const manifests = [gen("a", ["root"], ["a_out"])];
    const captured: GeneratorContext[] = [];
    const orch = new Orchestrator({
      profile: "webgl2",
      manifests,
      mode: "production",
      gpuCompute,
      generators: {
        a: (_m) =>
          fakeGenerator({
            onInit: (ctx) => captured.push(ctx),
            output: { a_out: { handle: "ok" as never } },
          }),
      },
    });
    expect(captured).toHaveLength(1);
    expect(captured[0].gpuCompute).toBe(gpuCompute);
    expect(captured[0].mode).toBe("production");
    expect(captured[0].bindings).toEqual([]);
    expect(() => captured[0].emitOutput("a_out", 1)).toThrow(/outside replay/i);
    const result = await orch.scheduleReplay("dataset.source", ["root"]);
    expect(result.published).toBe(true);
    orch.dispose();
  });
});
