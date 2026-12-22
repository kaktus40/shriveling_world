/**
 * L1 TDD scaffold tests for orchestrator.test.
 * Contains one atomic REQ-traceable test placeholder per requirement assigned
 * to this domain; real assertions will replace TODOs as contracts/impl land.
 */
import { describe, expect, it } from "vitest";
import type { GeneratorManifest } from "../../src/contracts/manifest";
import { buildDag } from "../../src/core/orchestrator/dag";
import { createOrchestrator } from "../../src/core/orchestrator/orchestrator";

function manifest(): GeneratorManifest {
  return {
    id: "a",
    version: "1.0.0",
    kind: "gpu",
    ownerModule: "src/compute/generators/a.ts",
    inputs: [
      {
        name: "root",
        type: "f32[]",
        scope: "dataset",
        lifetime: "persistent",
        location: "gpu",
        optional: false,
        publish: false,
      },
    ],
    outputs: [
      {
        name: "a_out",
        type: "f32[]",
        scope: "dataset",
        lifetime: "persistent",
        location: "gpu",
        optional: false,
        publish: true,
      },
    ],
    dependencies: [],
    bindings: [
      { name: "a_out", access: "write", format: "f32", location: "gpu" },
    ],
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

describe("orchestrator.test (L2)", () => {
  describe("REQ-ORCH-001", () => {
    it("T-REQ-ORCH-001-I01 orchestrator is profile-bound; profile change creates new orchestrator", () => {
      const first = createOrchestrator({
        profile: "webgpu",
        manifests: [manifest()],
      });
      first.dispose();
      const second = createOrchestrator({
        profile: "webgl2",
        manifests: [manifest()],
      });
      expect(second).not.toBe(first);
      expect(second.profile).toBe("webgl2");
      second.dispose();
    });
  });

  describe("REQ-ORCH-002", () => {
    it("T-REQ-ORCH-002-U01 manifest/DAG validation rejects invalid graphs", () => {
      const m = manifest();
      expect(() => buildDag([{ ...m, dependencies: ["ghost"] }])).toThrow(
        /unknown dependency/i,
      );
      expect(() =>
        buildDag([
          { ...m, inputs: [{ ...m.inputs[0], name: "b_out" }] },
          {
            ...m,
            id: "b",
            inputs: [{ ...m.inputs[0], name: "a_out" }],
            outputs: [{ ...m.outputs[0], name: "b_out" }],
          },
        ]),
      ).toThrow(/cycle/i);
    });
  });

  describe("REQ-ORCH-003", () => {
    it("T-REQ-ORCH-003-U01 named resources/bindings are resolved by orchestrator", () => {
      const orch = createOrchestrator({
        profile: "webgpu",
        manifests: [manifest()],
      });
      expect(orch.resources.bindingsFor(manifest())).toHaveLength(1);
      orch.dispose();
    });
  });

  describe("REQ-ORCH-006", () => {
    it.todo(
      "T-REQ-ORCH-006-I01 query worker debounce 250ms and stale-result suppression",
    );
  });
});
