/**
 * @module tests/orchestrator/orchestrator.test
 * RED/GREEN tests for REQ-CORE-001, REQ-CORE-002, REQ-ORCH-001..003,
 * scene initialization hooks, and event subscriptions.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CoreEvent } from "../../src/contracts/index.js";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";

const tempDirs: string[] = [];

function createTestRoot() {
  const root = mkdtempSync(join(tmpdir(), "sw-orch-"));
  tempDirs.push(root);
  const folder = join(root, "alpha-gen");
  mkdirSync(folder, { recursive: true });
  const manifest = {
    id: "alpha-gen",
    version: "1.0.0",
    kind: "cpu",
    ownerModule: "src/compute/generators/alpha-gen/index.ts",
    inputs: [],
    outputs: [
      {
        name: "alphaOut",
        type: "Float32Array",
        scope: "dataset",
        lifetime: "persistent",
        location: "cpu",
        optional: false,
        publish: true,
      },
    ],
    dependencies: [],
    bindings: [],
    scopes: ["dataset"],
    sizePolicy: { mode: "derived", owner: "orchestrator" },
    numeric: { units: "none", precision: "f32" },
    triggers: ["dataset"],
    validation: [{ kind: "finite", target: "alphaOut" }],
  };
  writeFileSync(
    join(folder, "manifest.json"),
    JSON.stringify(manifest),
    "utf8",
  );
  writeFileSync(
    join(folder, "index.ts"),
    `export const manifest = ${JSON.stringify(manifest)};
export function createGenerator() {
  return { manifest, init() {}, run() { return 0; }, dispose() {} };
}`,
    "utf8",
  );
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("REQ-CORE-001 & REQ-CORE-002: Orchestrator lifecycle and scene hooks", () => {
  it("invokes scene reset/lights/textures hook on createOrchestrator and emits runtime events", async () => {
    const root = createTestRoot();
    const onScenePrepare = vi.fn();
    const events: CoreEvent[] = [];

    const core = createShrivelingCore({
      generatorRoot: root,
      onScenePrepare,
    });
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: ["alpha-gen"],
      textures: {
        worldMapUrl: "/world.png",
        countriesGeoJsonUrl: "/countries.geojson",
      },
    });

    expect(onScenePrepare).toHaveBeenCalledTimes(1);
    const unsub = orch.subscribe((e) => events.push(e));
    await orch.loadDataset({ csvFiles: [] });
    await orch.dispose();
    unsub();

    expect(events.some((e) => e.type === "dataset")).toBe(true);
    expect(
      events.some((e) => e.type === "runtime" && e.status === "disposed"),
    ).toBe(true);
  });
});
