/**
 * L2 TDD tests for manifest DAG construction and validation.
 * Checks topological ordering, dependency integrity, and rejection of cycles
 * or type mismatches before any generator execution exists.
 */
import { describe, expect, it } from "vitest";
import type { GeneratorManifest } from "../../src/contracts/manifest";
import {
  buildDag,
  collectDirtySubgraph,
} from "../../src/core/orchestrator/dag";

function gen(
  id: string,
  inputs: string[],
  outputs: string[],
  type = "f32[]",
): GeneratorManifest {
  return {
    id,
    version: "1.0.0",
    kind: "gpu",
    ownerModule: `src/compute/generators/${id}.ts`,
    inputs: inputs.map((name) => ({
      name,
      type,
      scope: "dataset",
      lifetime: "persistent",
      location: "gpu",
      optional: false,
      publish: false,
    })),
    outputs: outputs.map((name) => ({
      name,
      type,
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

describe("REQ-ORCH-002 DAG validation", () => {
  it("T-REQ-ORCH-002-U02 builds a topological order for a valid chain", () => {
    const graph = buildDag([
      gen("b", ["a_out"], ["b_out"]),
      gen("a", ["root"], ["a_out"]),
    ]);
    expect(graph.order).toEqual(["a", "b"]);
  });

  it("T-REQ-ORCH-002-U03 rejects cycles", () => {
    expect(() =>
      buildDag([
        gen("a", ["b_out"], ["a_out"]),
        gen("b", ["a_out"], ["b_out"]),
      ]),
    ).toThrow(/cycle/i);
  });

  it("T-REQ-ORCH-002-U04 rejects duplicate generator IDs", () => {
    expect(() =>
      buildDag([gen("a", [], ["a_out"]), gen("a", [], ["other_out"])]),
    ).toThrow(/duplicate/i);
  });

  it("T-REQ-ORCH-002-U05 rejects unknown declared generator dependencies", () => {
    const m = gen("a", [], ["a_out"]);
    expect(() => buildDag([{ ...m, dependencies: ["missing"] }])).toThrow(
      /unknown dependency/i,
    );
  });

  it("T-REQ-ORCH-002-U06 rejects input/output type mismatches", () => {
    expect(() =>
      buildDag([
        gen("a", [], ["a_out"], "f32[]"),
        gen("b", ["a_out"], ["b_out"], "u32[]"),
      ]),
    ).toThrow(/type mismatch/i);
  });

  it("T-REQ-ORCH-002-U07 rejects malformed manifests", () => {
    expect(() =>
      buildDag([{ ...gen("a", [], ["a_out"]), kind: "qpu" as never }]),
    ).toThrow();
  });

  it("T-REQ-ORCH-002-U08 computes the minimal dirty subgraph in topological order", () => {
    const graph = buildDag([
      gen("a", ["root"], ["a_out"]),
      gen("b", ["a_out"], ["b_out"]),
      gen("c", ["other_root"], ["c_out"]),
      gen("d", ["b_out", "c_out"], ["d_out"]),
    ]);
    expect(collectDirtySubgraph(graph, ["root"])).toEqual(["a", "b", "d"]);
  });
});
