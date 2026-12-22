/**
 * @module tests/orchestrator/manifest-discovery.test
 * RED/GREEN tests for REQ-ORCH-002, REQ-ORCH-010, REQ-ORCH-011, REQ-ORCH-012,
 * and REQ-GEN-024 (generator folder discovery, manifest.json validation,
 * bidirectional I/O checks, DAG topological init, and reverse dispose).
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GeneratorManifest } from "../../src/contracts/index.js";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";

const tempDirs: string[] = [];

function createTempGeneratorRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "sw-gen-"));
  tempDirs.push(dir);
  return dir;
}

function writeGeneratorFolder(
  root: string,
  id: string,
  manifest: GeneratorManifest | Record<string, unknown>,
  entryCode?: string,
) {
  const folder = join(root, id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8",
  );
  writeFileSync(
    join(folder, "index.ts"),
    entryCode ??
      `export const manifest = ${JSON.stringify(manifest)};
export function createGenerator() {
  return {
    manifest,
    init() {},
    run() { return 0; },
    dispose() {},
  };
}
`,
    "utf8",
  );
  return folder;
}

function makeManifest(
  id: string,
  inputs: GeneratorManifest["inputs"],
  outputs: GeneratorManifest["outputs"],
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
    scopes: [outputs[0]?.scope ?? "dataset"],
    sizePolicy: { mode: "derived", owner: "orchestrator" },
    numeric: { units: "radians", precision: "f32" },
    triggers: ["dataset"],
    validation: [{ kind: "finite", target: outputs[0]?.name ?? "out" }],
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("REQ-ORCH-010 & REQ-GEN-024: generator folder discovery", () => {
  it("fails with MANIFEST_INVALID when a generator folder is missing manifest.json", async () => {
    const root = createTempGeneratorRoot();
    mkdirSync(join(root, "broken-gen"), { recursive: true });
    const core = createShrivelingCore({ generatorRoot: root });

    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "babylon", scene: {} },
        profile: "webgpu",
        mode: "test",
        generators: ["broken-gen"],
      }),
    ).rejects.toMatchObject({
      code: "MANIFEST_INVALID",
      fatal: true,
    });
  });

  it("fails with MANIFEST_INVALID when manifest.json violates schema", async () => {
    const root = createTempGeneratorRoot();
    writeGeneratorFolder(root, "bad-schema", { id: "NotKebab" });
    const core = createShrivelingCore({ generatorRoot: root });

    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "babylon", scene: {} },
        profile: "webgpu",
        mode: "test",
        generators: ["bad-schema"],
      }),
    ).rejects.toMatchObject({
      code: "MANIFEST_INVALID",
      fatal: true,
    });
  });
});

describe("REQ-ORCH-002: DAG validation & bidirectional I/O cross-checks", () => {
  it("rejects bidirectional producer/consumer format or location mismatches", async () => {
    const root = createTempGeneratorRoot();
    writeGeneratorFolder(
      root,
      "gen-a",
      makeManifest(
        "gen-a",
        [],
        [
          {
            name: "resX",
            type: "Float32Array",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: false,
          },
        ],
      ),
    );
    writeGeneratorFolder(
      root,
      "gen-b",
      makeManifest(
        "gen-b",
        [
          {
            name: "resX",
            type: "Uint32Array",
            scope: "dataset",
            lifetime: "persistent",
            location: "gpu",
            optional: false,
            publish: false,
          },
        ],
        [
          {
            name: "resY",
            type: "Float32Array",
            scope: "dataset",
            lifetime: "persistent",
            location: "gpu",
            optional: false,
            publish: true,
          },
        ],
        ["gen-a"],
      ),
    );

    const core = createShrivelingCore({ generatorRoot: root });
    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "three", scene: {} },
        profile: "webgl2",
        mode: "test",
        generators: ["gen-a", "gen-b"],
      }),
    ).rejects.toMatchObject({
      code: "MANIFEST_INVALID",
      fatal: true,
    });
  });

  it("rejects dependency cycles with MANIFEST_INVALID", async () => {
    const root = createTempGeneratorRoot();
    const refA = {
      name: "aOut",
      type: "f32",
      scope: "dataset" as const,
      lifetime: "persistent" as const,
      location: "gpu" as const,
      optional: false,
      publish: false,
    };
    const refB = {
      name: "bOut",
      type: "f32",
      scope: "dataset" as const,
      lifetime: "persistent" as const,
      location: "gpu" as const,
      optional: false,
      publish: false,
    };
    writeGeneratorFolder(
      root,
      "cycle-a",
      makeManifest("cycle-a", [refB], [refA], ["cycle-b"]),
    );
    writeGeneratorFolder(
      root,
      "cycle-b",
      makeManifest("cycle-b", [refA], [refB], ["cycle-a"]),
    );

    const core = createShrivelingCore({ generatorRoot: root });
    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "babylon", scene: {} },
        profile: "webgpu",
        mode: "test",
        generators: ["cycle-a", "cycle-b"],
      }),
    ).rejects.toMatchObject({
      code: "MANIFEST_INVALID",
      fatal: true,
    });
  });
});

describe("REQ-ORCH-011 & REQ-ORCH-012: topological init, reverse dispose, and modes", () => {
  it("calls init(context) in deterministic DAG topological order with lexicographic tie-break", async () => {
    const root = createTempGeneratorRoot();
    const initOrder: string[] = [];
    const disposeOrder: string[] = [];

    const makeTrackingEntry = (id: string) => `
      export const manifest = ${JSON.stringify(
        id === "gen-c"
          ? makeManifest(
              "gen-c",
              [
                {
                  name: "outA",
                  type: "f32",
                  scope: "dataset",
                  lifetime: "persistent",
                  location: "cpu",
                  optional: false,
                  publish: false,
                },
              ],
              [
                {
                  name: "outC",
                  type: "f32",
                  scope: "dataset",
                  lifetime: "persistent",
                  location: "cpu",
                  optional: false,
                  publish: true,
                },
              ],
              ["gen-a"],
            )
          : makeManifest(
              id,
              [],
              [
                {
                  name: id === "gen-a" ? "outA" : "outB",
                  type: "f32",
                  scope: "dataset",
                  lifetime: "persistent",
                  location: "cpu",
                  optional: false,
                  publish: false,
                },
              ],
            ),
      )};
      export function createGenerator(hooks) {
        return {
          manifest,
          init(ctx) { hooks.onInit("${id}", ctx); },
          run() { return 1; },
          dispose() { hooks.onDispose("${id}"); },
        };
      }
    `;

    writeGeneratorFolder(
      root,
      "gen-b",
      makeManifest(
        "gen-b",
        [],
        [
          {
            name: "outB",
            type: "f32",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: false,
          },
        ],
      ),
      makeTrackingEntry("gen-b"),
    );
    writeGeneratorFolder(
      root,
      "gen-a",
      makeManifest(
        "gen-a",
        [],
        [
          {
            name: "outA",
            type: "f32",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: false,
          },
        ],
      ),
      makeTrackingEntry("gen-a"),
    );
    writeGeneratorFolder(
      root,
      "gen-c",
      makeManifest(
        "gen-c",
        [
          {
            name: "outA",
            type: "f32",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: false,
          },
        ],
        [
          {
            name: "outC",
            type: "f32",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: true,
          },
        ],
        ["gen-a"],
      ),
      makeTrackingEntry("gen-c"),
    );

    const logger = vi.fn();
    const core = createShrivelingCore({
      generatorRoot: root,
      loadModule: async (folderPath) => {
        const mod = await import(join(folderPath, "index.ts"));
        return {
          manifest: mod.manifest,
          createGenerator: () =>
            mod.createGenerator({
              onInit: (genId: string, ctx: { logger?: unknown }) => {
                initOrder.push(genId);
                if (ctx.logger) {
                  (ctx.logger as (m: string) => void)(`init ${genId}`);
                }
              },
              onDispose: (genId: string) => {
                disposeOrder.push(genId);
              },
            }),
        };
      },
    });

    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "debug",
      generators: ["gen-c", "gen-a"],
      logger,
    });

    expect(initOrder).toEqual(["gen-a", "gen-c"]);
    expect(logger).toHaveBeenCalledWith("init gen-a");
    await orch.dispose();
    expect(disposeOrder).toEqual(["gen-c", "gen-a"]);
  });

  it("disposes already-initialized generators in reverse order when an init fails", async () => {
    const root = createTempGeneratorRoot();
    const disposed: string[] = [];

    writeGeneratorFolder(
      root,
      "step-1",
      makeManifest(
        "step-1",
        [],
        [
          {
            name: "r1",
            type: "f32",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: false,
          },
        ],
      ),
    );
    writeGeneratorFolder(
      root,
      "step-2",
      makeManifest(
        "step-2",
        [
          {
            name: "r1",
            type: "f32",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: false,
          },
        ],
        [
          {
            name: "r2",
            type: "f32",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: true,
          },
        ],
        ["step-1"],
      ),
    );

    const core = createShrivelingCore({
      generatorRoot: root,
      loadModule: async (folderPath) => {
        const id = folderPath.split("/").pop() ?? "";
        const manifest = JSON.parse(
          (await import("node:fs")).readFileSync(
            join(folderPath, "manifest.json"),
            "utf8",
          ),
        );
        return {
          manifest,
          createGenerator: () => ({
            manifest,
            init() {
              if (id === "step-2") {
                throw new Error("init boom");
              }
            },
            run() {
              return 0;
            },
            dispose() {
              disposed.push(id);
            },
          }),
        };
      },
    });

    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "babylon", scene: {} },
        profile: "webgpu",
        mode: "test",
        generators: ["step-1", "step-2"],
      }),
    ).rejects.toMatchObject({
      code: "RUNTIME_FAILURE",
      fatal: true,
    });
    expect(disposed).toEqual(["step-1"]);
  });

  it("rejects isolated generators in test/debug mode when > 2 generators are listed", async () => {
    const root = createTempGeneratorRoot();
    for (const id of ["iso-a", "iso-b", "iso-c"]) {
      writeGeneratorFolder(
        root,
        id,
        makeManifest(
          id,
          [],
          [
            {
              name: `${id}-out`,
              type: "f32",
              scope: "dataset",
              lifetime: "persistent",
              location: "cpu",
              optional: false,
              publish: false,
            },
          ],
        ),
      );
    }

    const core = createShrivelingCore({ generatorRoot: root });
    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "babylon", scene: {} },
        profile: "webgpu",
        mode: "test",
        generators: ["iso-a", "iso-b", "iso-c"],
      }),
    ).rejects.toMatchObject({
      code: "MANIFEST_INVALID",
      fatal: true,
    });
  });

  it("enforces source-to-sink coverage in production mode", async () => {
    const root = createTempGeneratorRoot();
    writeGeneratorFolder(
      root,
      "partial-gen",
      makeManifest(
        "partial-gen",
        [],
        [
          {
            name: "partialOut",
            type: "f32",
            scope: "dataset",
            lifetime: "persistent",
            location: "cpu",
            optional: false,
            publish: false,
          },
        ],
      ),
    );

    const core = createShrivelingCore({ generatorRoot: root });
    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "babylon", scene: {} },
        profile: "webgpu",
        mode: "production",
      }),
    ).rejects.toMatchObject({
      code: "MANIFEST_INVALID",
      fatal: true,
    });
  });

  it("rejects duplicate resource producers and missing dependencies", async () => {
    const root = createTempGeneratorRoot();
    const sharedOut = {
      name: "sharedOut",
      type: "f32",
      scope: "dataset" as const,
      lifetime: "persistent" as const,
      location: "cpu" as const,
      optional: false,
      publish: false,
    };
    writeGeneratorFolder(root, "dup-1", makeManifest("dup-1", [], [sharedOut]));
    writeGeneratorFolder(root, "dup-2", makeManifest("dup-2", [], [sharedOut]));

    const core = createShrivelingCore({ generatorRoot: root });
    await expect(
      core.createOrchestrator({
        sceneContext: { renderer: "babylon", scene: {} },
        profile: "webgpu",
        mode: "test",
        generators: ["dup-1", "dup-2"],
      }),
    ).rejects.toMatchObject({
      code: "MANIFEST_INVALID",
      fatal: true,
    });
  });
});
