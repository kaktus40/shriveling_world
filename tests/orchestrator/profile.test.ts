/**
 * @module tests/orchestrator/profile.test
 * RED/GREEN tests for REQ-CORE-001 (multi-instance isolation) and REQ-ORCH-001
 * (profile bound at creation).
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";

const tempDirs: string[] = [];

function createMinimalRoot() {
  const root = mkdtempSync(join(tmpdir(), "sw-prof-"));
  tempDirs.push(root);
  const folder = join(root, "solo-gen");
  mkdirSync(folder, { recursive: true });
  const manifest = {
    id: "solo-gen",
    version: "1.0.0",
    kind: "cpu",
    ownerModule: "src/compute/generators/solo-gen/index.ts",
    inputs: [],
    outputs: [
      {
        name: "soloOut",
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
    validation: [{ kind: "finite", target: "soloOut" }],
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

describe("REQ-ORCH-001 & REQ-CORE-001: profile binding and multi-instance isolation", () => {
  it("binds profile at orchestrator creation and supports multiple independent instances", async () => {
    const root = createMinimalRoot();
    const core = createShrivelingCore({ generatorRoot: root });

    const orchA = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: { id: "sceneA" } },
      profile: "webgpu",
      mode: "test",
      generators: ["solo-gen"],
    });
    const orchB = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: { id: "sceneB" } },
      profile: "webgl2",
      mode: "test",
      generators: ["solo-gen"],
    });

    expect(orchA).not.toBe(orchB);
    expect(orchA.profile).toBe("webgpu");
    expect(orchB.profile).toBe("webgl2");

    orchA.setActiveYear(2010);
    expect(orchA.getPublishedState().year).toBe(2010);
    expect(orchB.getPublishedState().year).toBeNull();

    await orchA.dispose();
    await orchB.dispose();
  });
});
