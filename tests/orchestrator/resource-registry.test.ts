/**
 * L2 TDD tests for orchestrator-managed named resources and atomic publication.
 * Verifies resource resolution, binding lookup, publication reference swap,
 * and scope release without full-state memory snapshot copies.
 */
import { describe, expect, it } from "vitest";
import type { GeneratorManifest } from "../../src/contracts/manifest";
import { ResourceRegistry } from "../../src/core/orchestrator/resource-registry";

function ref(
  name: string,
  scope: "dataset" | "topology" | "on-demand" | "ephemeral" = "dataset",
) {
  return {
    name,
    type: "f32[]",
    scope,
    lifetime: "persistent" as const,
    location: "gpu" as const,
    optional: false,
    publish: true,
  };
}

function manifest(): GeneratorManifest {
  return {
    id: "a",
    version: "1.0.0",
    kind: "gpu",
    ownerModule: "src/compute/generators/a.ts",
    inputs: [ref("root")],
    outputs: [ref("a_out")],
    dependencies: [],
    bindings: [
      { name: "root", access: "read", format: "f32", location: "gpu" },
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

describe("REQ-ORCH-003 named resource resolution", () => {
  it("T-REQ-ORCH-003-U02 registers and resolves declared resources", () => {
    const registry = new ResourceRegistry();
    registry.register(ref("root"));
    expect(registry.resolve("root")?.location).toBe("gpu");
    expect(registry.resolve("missing")).toBeUndefined();
  });

  it("T-REQ-ORCH-003-U03 rejects conflicting re-registration", () => {
    const registry = new ResourceRegistry();
    registry.register(ref("root"));
    expect(() =>
      registry.register({ ...ref("root"), location: "cpu" }),
    ).toThrow(/conflict/i);
    registry.register(ref("root"));
  });

  it("T-REQ-ORCH-003-U04 resolves manifest bindings to declared resources", () => {
    const registry = new ResourceRegistry();
    registry.register(ref("root"));
    registry.register(ref("a_out"));
    const bindings = registry.bindingsFor(manifest());
    expect(bindings.map((b) => [b.name, b.access, b.location])).toEqual([
      ["root", "read", "gpu"],
      ["a_out", "write", "gpu"],
    ]);
  });

  it("T-REQ-ORCH-003-U05 swaps published outputs atomically and releases scopes", () => {
    const registry = new ResourceRegistry();
    registry.register(ref("a_out"));
    const first = { handle: "h1" as never };
    const second = { handle: "h2" as never };
    registry.publish({ a_out: first });
    const before = registry.published.get("a_out");
    expect(before).toBe(first);
    expect(registry.publicationId).toBe(1);
    registry.publish({ a_out: second });
    expect(registry.published.get("a_out")).toBe(second);
    expect(registry.publicationId).toBe(2);
    registry.release("dataset");
    expect(registry.published.size).toBe(0);
    expect(registry.resolve("a_out")).toBeUndefined();
  });

  it("T-REQ-ORCH-003-U06 rejects publishing undeclared or non-publishable outputs", () => {
    const registry = new ResourceRegistry();
    expect(() => registry.publish({ unknown: 1 })).toThrow(/undeclared/i);
    registry.register({ ...ref("internal"), publish: false });
    expect(() => registry.publish({ internal: 1 })).toThrow(/not publishable/i);
  });
});
