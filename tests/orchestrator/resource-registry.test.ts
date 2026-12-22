/**
 * @module tests/orchestrator/resource-registry.test
 * RED/GREEN tests for REQ-ORCH-003 (named resource registry and atomic handle publication).
 */

import { describe, expect, it } from "vitest";
import { ResourceRegistry } from "../../src/core/orchestrator/resource-registry.js";

describe("REQ-ORCH-003: ResourceRegistry", () => {
  it("registers, publishes atomically with incrementing version, and releases by scope", () => {
    const registry = new ResourceRegistry();
    registry.register({
      name: "tPaysRadians",
      type: "Float32Array",
      scope: "dataset",
      lifetime: "persistent",
      location: "gpu",
      optional: false,
      publish: false,
    });

    const initial = registry.resolve("tPaysRadians");
    expect(initial.version).toBe(0);
    expect(initial.location).toBe("gpu");

    const v1 = registry.publish("tPaysRadians", new Float32Array([1, 2, 3]));
    expect(v1.version).toBe(1);
    expect(registry.getPayload("tPaysRadians")).toBeInstanceOf(Float32Array);

    registry.releaseScope("dataset");
    expect(registry.getPayload("tPaysRadians")).toBeUndefined();
  });

  it("throws when resolving an undeclared resource", () => {
    const registry = new ResourceRegistry();
    expect(() => registry.resolve("missing")).toThrow();
  });
});
