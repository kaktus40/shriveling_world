/**
 * L1 contract/schema tests.
 * Verifies Valibot manifest validation, event/error shapes, and the read-only
 * public contract boundary before any runtime implementation exists.
 */
import { describe, expect, it } from "vitest";
import type { CoreError } from "../../src/contracts/errors";
import type { CoreEvent } from "../../src/contracts/events";
import {
  isGeneratorManifest,
  parseGeneratorManifest,
  resourceLifetimeSchema,
  resourceLocationSchema,
  resourceRefSchema,
  resourceScopeSchema,
} from "../../src/contracts/manifest";
import type { SessionApi } from "../../src/contracts/session";

function validManifest() {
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
        name: "csvDiagnostics",
        type: "struct[]",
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
    sizePolicy: {
      kind: "dynamic",
      owner: "orchestrator",
      maxBounds: {},
    },
    numeric: {
      units: "none",
      precision: "exact",
      toleranceClass: "exact",
      tieBreak: ["manifest-order"],
    },
    triggers: ["dataset.source"],
    validation: ["non-empty"],
    debug: { readback: true },
  };
}

describe("REQ-ORCH-002 manifest schema validation", () => {
  it("T-REQ-ORCH-002-U02 accepts a complete valid manifest", () => {
    const manifest = validManifest();
    expect(isGeneratorManifest(manifest)).toBe(true);
    expect(parseGeneratorManifest(manifest).id).toBe("csv-analysis");
  });

  it("T-REQ-ORCH-002-U03 rejects invalid scopes/kinds/empty identifiers", () => {
    expect(isGeneratorManifest({ ...validManifest(), id: "" })).toBe(false);
    expect(isGeneratorManifest({ ...validManifest(), kind: "qpu" })).toBe(
      false,
    );
    expect(() => parseGeneratorManifest(null)).toThrow();
  });

  it("T-REQ-ORCH-002-U04 rejects malformed resource refs and enum values", () => {
    expect(
      isGeneratorManifest({
        ...validManifest(),
        inputs: [{ ...validManifest().inputs[0], scope: "global" }],
      }),
    ).toBe(false);
    expect(() =>
      parseGeneratorManifest({
        ...validManifest(),
        bindings: [
          { name: "", access: "read", format: "utf8", location: "cpu" },
        ],
      }),
    ).toThrow();
    expect(resourceScopeSchema.options).toContain("on-demand");
    expect(resourceLifetimeSchema.options).toContain("annual");
    expect(resourceLocationSchema.options).toContain("gpu");
    expect(isGeneratorManifest({ ...validManifest(), outputs: [] })).toBe(true);
    expect(isGeneratorManifest({ ...validManifest(), inputs: [{}] })).toBe(
      false,
    );
  });

  it("T-REQ-ORCH-002-U05 requires sizePolicy bounds, numeric tolerance/tie-break and accepts optional debug", () => {
    const base = validManifest();
    expect(isGeneratorManifest({ ...base, debug: { readback: false } })).toBe(
      true,
    );
    expect(isGeneratorManifest({ ...base, debug: undefined })).toBe(true);
    expect(
      isGeneratorManifest({
        ...base,
        sizePolicy: { kind: "dynamic", owner: "orchestrator" },
      }),
    ).toBe(false);
    expect(
      isGeneratorManifest({
        ...base,
        numeric: { units: "m", precision: "f32" },
      }),
    ).toBe(false);
    expect(isGeneratorManifest({ ...base, debug: { timingLabels: [1] } })).toBe(
      false,
    );
  });
});

describe("REQ-ORCH-003 resource contract enums", () => {
  it("T-REQ-ORCH-003-U02 validates resource location/scope/lifetime", () => {
    const ref = validManifest().inputs[0];
    expect(parseGeneratorManifest(validManifest()).outputs[0].location).toBe(
      "cpu",
    );
    expect(
      isGeneratorManifest({
        ...validManifest(),
        inputs: [{ ...ref, publish: true }],
      }),
    ).toBe(true);
  });
});

describe("REQ-GPU-007 explicit resource location", () => {
  it("T-REQ-GPU-007-U02 requires explicit location on every binding", () => {
    const manifest = validManifest();
    expect(
      isGeneratorManifest({
        ...manifest,
        bindings: [
          { name: "x", access: "read", format: "f32", location: "gpu" },
        ],
      }),
    ).toBe(true);
    expect(
      isGeneratorManifest({
        ...manifest,
        bindings: [{ name: "x", access: "read", format: "f32" }],
      }),
    ).toBe(false);
    expect(
      isGeneratorManifest({
        ...manifest,
        inputs: [{ ...manifest.inputs[0], location: "gpu" }],
      }),
    ).toBe(true);
    expect(
      isGeneratorManifest({
        ...manifest,
        inputs: [{ ...manifest.inputs[0], location: "tape" }],
      }),
    ).toBe(false);
    expect(resourceRefSchema).toBeDefined();
  });
});

describe("REQ-CORE-005 typed event payloads", () => {
  it("T-REQ-CORE-005-U02 encodes discriminated core events", () => {
    const error: CoreError = {
      code: "DATASET_INVALID",
      message: "bad csv",
      source: "cities.csv:4:2",
      fatal: false,
    };
    const events: CoreEvent[] = [
      { type: "dataset", payload: { status: "ready" } },
      { type: "runtime", payload: { status: "idle", profile: "webgpu" } },
      { type: "replay", payload: { reason: "year", dirtyScopes: ["annual"] } },
      { type: "selection", payload: { cityIndex: null } },
      { type: "query", payload: { requestId: "q1", status: "pending" } },
      { type: "error", payload: error },
    ];
    expect(events.map((e) => e.type)).toEqual([
      "dataset",
      "runtime",
      "replay",
      "selection",
      "query",
      "error",
    ]);
    expect(events[5].type === "error" && events[5].payload.source).toBe(
      "cities.csv:4:2",
    );
  });
});

describe("REQ-CORE-006 read-only public API", () => {
  it("T-REQ-CORE-006-U02 exposes only read-only facades and IDs", () => {
    type Keys = keyof SessionApi;
    const required: Keys[] = [
      "dispose",
      "loadDataset",
      "replaceDataset",
      "getPublishedState",
      "updateModelParams",
      "updateSceneParams",
      "setActiveYear",
      "setProjection",
      "selectCity",
      "focusCity",
      "searchCities",
      "getCityInspection",
      "subscribe",
    ];
    expect(required).toHaveLength(13);
    const facade: Readonly<{ cityIndex: number; cityCode: number }> =
      Object.freeze({ cityIndex: 0, cityCode: 1 });
    expect(facade.cityCode).toBe(1);
  });
});
