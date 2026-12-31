/**
 * @module tests/core/contracts.test
 * Contract validation tests for `src/contracts/` (Valibot schemas, stable IDs,
 * execution modes, compute profiles, error codes, and manifest validation).
 */

import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_CONE_SECTOR_COUNTS,
  COMPUTE_PROFILES,
  CORE_ERROR_CODES,
  createOrchestratorConfigSchema,
  DATA_SCOPES,
  EXECUTION_MODES,
  GENERATOR_KINDS,
  generatorManifestSchema,
  isAllowedConeSectorCount,
  isCoreError,
  MAX_NEIGHBOR_LIMIT,
  parseGeneratorManifest,
  RESOURCE_LIFETIMES,
  RESOURCE_LOCATIONS,
  resourceRefSchema,
  TPAYS_AZIMUTH_SAMPLE_COUNT,
} from "../../src/contracts/index.js";

function makeValidManifest(overrides: Record<string, unknown> = {}) {
  return {
    id: "static-city-matrices",
    version: "1.0.0",
    kind: "cpu",
    ownerModule: "src/compute/generators/static-city-matrices/index.ts",
    inputs: [
      {
        name: "cityLonLatRadians",
        type: "Float32Array",
        scope: "dataset",
        lifetime: "persistent",
        location: "cpu",
        optional: false,
        publish: false,
      },
    ],
    outputs: [
      {
        name: "cityNedToEcef",
        type: "mat4x4<f32>[]",
        scope: "dataset",
        lifetime: "persistent",
        location: "shared",
        optional: false,
        publish: false,
      },
    ],
    dependencies: ["dataset-normalization"],
    bindings: [
      {
        name: "cityLonLatRadians",
        access: "read",
        format: "vec2<f32>",
        location: "cpu",
      },
      {
        name: "cityNedToEcef",
        access: "write",
        format: "mat4x4<f32>",
        location: "shared",
        bindingIndex: 0,
      },
    ],
    scopes: ["dataset"],
    sizePolicy: {
      mode: "derived",
      owner: "orchestrator",
      maxElementsFormula: "cityCount",
    },
    numeric: {
      units: "meters, radians",
      precision: "f32",
      tolerance: 1e-5,
      tieBreak: "cityCode ascending",
    },
    triggers: ["dataset"],
    validation: [
      {
        kind: "finite",
        target: "cityNedToEcef",
      },
    ],
    debug: {
      readbackSupported: true,
      timingLabel: "static-city-matrices",
    },
    ...overrides,
  };
}

describe("REQ-GEN-024 / L1-CONTRACTS: src/contracts/ surface", () => {
  it("exposes canonical constants and domain invariants", () => {
    expect(COMPUTE_PROFILES).toEqual(["webgpu", "webgl2"]);
    expect(EXECUTION_MODES).toEqual(["production", "test", "debug"]);
    expect(DATA_SCOPES).toEqual([
      "dataset",
      "topology",
      "on-demand",
      "ephemeral",
    ]);
    expect(RESOURCE_LIFETIMES).toEqual(["persistent", "annual", "transient"]);
    expect(RESOURCE_LOCATIONS).toEqual(["cpu", "gpu", "shared"]);
    expect(GENERATOR_KINDS).toEqual(["cpu", "gpu", "hybrid"]);
    expect(ALLOWED_CONE_SECTOR_COUNTS).toEqual([1, 2, 3, 4, 6, 9, 12, 18, 36]);
    expect(MAX_NEIGHBOR_LIMIT).toBe(100);
    expect(TPAYS_AZIMUTH_SAMPLE_COUNT).toBe(360);
    expect(CORE_ERROR_CODES).toContain("MANIFEST_INVALID");
    expect(CORE_ERROR_CODES).toContain("DATASET_INVALID");
    expect(CORE_ERROR_CODES).toContain("DATASET_AMBIGUOUS_DIALECT");
    expect(CORE_ERROR_CODES).toContain("RUNTIME_FAILURE");
  });

  it("validates allowed coneSectorCount factors of 36", () => {
    for (const factor of [1, 2, 3, 4, 6, 9, 12, 18, 36]) {
      expect(isAllowedConeSectorCount(factor)).toBe(true);
    }
    for (const invalid of [0, -1, 5, 7, 10, 24, 72]) {
      expect(isAllowedConeSectorCount(invalid)).toBe(false);
    }
  });

  it("validates a complete generator manifest.json payload", () => {
    const valid = makeValidManifest();
    const parsed = parseGeneratorManifest(valid);
    expect(parsed.id).toBe("static-city-matrices");
    expect(parsed.kind).toBe("cpu");
    expect(v.is(generatorManifestSchema, valid)).toBe(true);
  });

  it("rejects invalid generator manifests with Valibot issues", () => {
    expect(() =>
      parseGeneratorManifest(makeValidManifest({ id: "NotKebabCase" })),
    ).toThrow();
    expect(() =>
      parseGeneratorManifest(makeValidManifest({ kind: "wasm" })),
    ).toThrow();
    expect(() =>
      parseGeneratorManifest(makeValidManifest({ ownerModule: "" })),
    ).toThrow();
    expect(() =>
      parseGeneratorManifest(makeValidManifest({ scopes: [] })),
    ).toThrow();
    expect(() =>
      parseGeneratorManifest(
        makeValidManifest({
          outputs: [
            {
              name: "",
              type: "f32",
              scope: "dataset",
              lifetime: "persistent",
              location: "gpu",
              optional: false,
              publish: true,
            },
          ],
        }),
      ),
    ).toThrow();
  });

  it("validates resourceRefSchema individually", () => {
    const ref = {
      name: "tPaysRadians",
      type: "Float32Array",
      scope: "dataset",
      lifetime: "persistent",
      location: "gpu",
      optional: false,
      publish: false,
    };
    expect(v.parse(resourceRefSchema, ref)).toEqual(ref);
  });

  it("validates createOrchestratorConfigSchema for production and test/debug modes", () => {
    const prodConfig = {
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "production",
    };
    expect(v.is(createOrchestratorConfigSchema, prodConfig)).toBe(true);

    const debugConfig = {
      sceneContext: { renderer: "three", scene: {} },
      profile: "webgl2",
      mode: "debug",
      generators: ["src/compute/generators/static-city-matrices"],
      textures: {
        worldMapUrl: "/textures/world.png",
        countriesGeoJsonUrl: "/datasets/countries.geojson",
      },
    };
    expect(v.is(createOrchestratorConfigSchema, debugConfig)).toBe(true);

    expect(
      v.is(createOrchestratorConfigSchema, {
        ...prodConfig,
        profile: "vulkan",
      }),
    ).toBe(false);
  });

  it("identifies typed CoreError objects via isCoreError", () => {
    expect(
      isCoreError({
        code: "MANIFEST_INVALID",
        message: "Invalid manifest.json",
        fatal: true,
      }),
    ).toBe(true);
    expect(isCoreError(null)).toBe(false);
    expect(isCoreError({ code: "UNKNOWN", message: "x", fatal: true })).toBe(
      false,
    );
    expect(isCoreError({ code: "MANIFEST_INVALID", message: 123 })).toBe(false);
  });

  it("validates optional radio-style variantGroup in generatorManifestSchema", () => {
    const withVariant = makeValidManifest({
      variantGroup: {
        group: "cone-intersections",
        discriminant: "cityNedToEcef",
        label: "O7 Optimized",
        default: true,
      },
    });
    const parsed = parseGeneratorManifest(withVariant);
    expect(parsed.variantGroup?.group).toBe("cone-intersections");
    expect(parsed.variantGroup?.discriminant).toBe("cityNedToEcef");
    expect(parsed.variantGroup?.default).toBe(true);

    expect(() =>
      parseGeneratorManifest(
        makeValidManifest({
          variantGroup: {
            group: "BadGroup",
            discriminant: "cityNedToEcef",
            label: "Bad",
          },
        }),
      ),
    ).toThrow();
  });
});
