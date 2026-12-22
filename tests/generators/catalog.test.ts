/**
 * L8 TDD tests for the compute generator catalog and manifests.
 * Verifies manifests validate against the contract schema and build a
 * deterministic DAG with consistent declared resources.
 */
import { describe, expect, it } from "vitest";
import { GENERATOR_CATALOG } from "../../src/compute/catalog";
import { cityContourIndexManifest } from "../../src/compute/generators/city-contour-index";
import { contourNvectorsManifest } from "../../src/compute/generators/contour-nvectors";
import { countryTessellationManifest } from "../../src/compute/generators/country-tessellation";
import {
  isGeneratorManifest,
  parseGeneratorManifest,
} from "../../src/contracts/manifest";
import { buildDag } from "../../src/core/orchestrator/dag";

describe("L8 generator manifests and catalogue", () => {
  it("validates the three L8 manifests and exposes a deterministic DAG", () => {
    expect(GENERATOR_CATALOG).toEqual([
      contourNvectorsManifest,
      cityContourIndexManifest,
      countryTessellationManifest,
    ]);
    for (const manifest of GENERATOR_CATALOG) {
      expect(isGeneratorManifest(manifest)).toBe(true);
      expect(parseGeneratorManifest(manifest)).toEqual(manifest);
    }
    const dag = buildDag(GENERATOR_CATALOG);
    expect(dag.order).toEqual([
      "contour-nvectors",
      "city-contour-index",
      "country-tessellation",
    ]);
    expect(dag.producers.get("contourPoints")).toBe("contour-nvectors");
    expect(dag.producers.get("contourMeta")).toBe("contour-nvectors");
    expect(dag.producers.get("cityContourIndex")).toBe("city-contour-index");
    expect(dag.producers.get("countryMeshTopology")).toBe(
      "country-tessellation",
    );
    expect(dag.externalInputs.has("geojsonContours")).toBe(true);
    expect(dag.externalInputs.has("maxSegmentRad")).toBe(true);
    expect(dag.externalInputs.has("cityLonLat")).toBe(true);
    expect(dag.externalInputs.has("spacing")).toBe(true);
    expect(dag.consumersByResource.get("contourPoints")).toEqual([
      "city-contour-index",
      "country-tessellation",
    ]);
  });
});
