/**
 * L2 TDD tests for profile-bound orchestrator creation.
 * Enforces that the active profile is chosen at creation time and that a
 * profile change requires creating a new orchestrator instance.
 */
import { describe, expect, it } from "vitest";
import type { GeneratorManifest } from "../../src/contracts/manifest";
import { createOrchestrator } from "../../src/core/orchestrator/orchestrator";

function manifest(): GeneratorManifest {
  return {
    id: "csv-analysis",
    version: "1.0.0",
    kind: "cpu",
    ownerModule: "src/compute/generators/csv-analysis.ts",
    inputs: [
      {
        name: "csvFiles",
        type: "text[]",
        scope: "dataset",
        lifetime: "persistent",
        location: "cpu",
        optional: false,
        publish: false,
      },
    ],
    outputs: [
      {
        name: "csvTables",
        type: "table[]",
        scope: "dataset",
        lifetime: "persistent",
        location: "cpu",
        optional: false,
        publish: true,
      },
    ],
    dependencies: [],
    bindings: [
      { name: "csvFiles", access: "read", format: "utf8", location: "cpu" },
    ],
    scopes: ["dataset"],
    sizePolicy: { kind: "dynamic", owner: "orchestrator", maxBounds: {} },
    numeric: {
      units: "none",
      precision: "exact",
      toleranceClass: "exact",
      tieBreak: ["manifest-order"],
    },
    triggers: ["dataset.source"],
    validation: ["non-empty"],
  };
}

describe("REQ-ORCH-001 profile-bound orchestrator", () => {
  it("T-REQ-ORCH-001-U02 binds the selected profile at creation", () => {
    const orch = createOrchestrator({
      profile: "webgpu",
      manifests: [manifest()],
    });
    expect(orch.profile).toBe("webgpu");
    expect("setProfile" in orch).toBe(false);
    orch.dispose();
  });

  it("T-REQ-ORCH-001-U03 resolves auto to webgpu when available", () => {
    const orch = createOrchestrator({
      profile: "auto",
      manifests: [manifest()],
      probe: () => ({ webgpu: true, webgl2: true }),
    });
    expect(orch.profile).toBe("webgpu");
    orch.dispose();
  });

  it("T-REQ-ORCH-001-U04 resolves auto with webgl2 fallback", () => {
    const orch = createOrchestrator({
      profile: "auto",
      manifests: [manifest()],
      probe: () => ({ webgpu: false, webgl2: true }),
    });
    expect(orch.profile).toBe("webgl2");
    orch.dispose();
  });

  it("T-REQ-ORCH-001-U05 rejects an unavailable explicit profile", () => {
    try {
      createOrchestrator({
        profile: "webgpu",
        manifests: [manifest()],
        probe: () => ({ webgpu: false, webgl2: true }),
      });
      throw new Error("Expected profile error");
    } catch (error) {
      expect(error).toMatchObject({ code: "RUNTIME_PROFILE_UNAVAILABLE" });
    }
  });

  it("T-REQ-ORCH-001-U06 requires a new orchestrator instance on profile change", () => {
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
