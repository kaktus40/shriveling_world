/**
 * Shared resource declarations for compute generator manifests.
 * Reusing the same ResourceRef objects keeps producer outputs and consumer
 * inputs declaration-compatible for orchestrator registration and DAG checks.
 */
import type { ResourceRef } from "../contracts/manifest";

/** Resource declaration helper used by the L8 generator catalogue. */
export const RESOURCES = {
  geojsonContours: {
    name: "geojsonContours",
    type: "geojson",
    scope: "dataset",
    lifetime: "persistent",
    location: "cpu",
    optional: false,
    publish: false,
  },
  maxSegmentRad: {
    name: "maxSegmentRad",
    type: "float",
    scope: "dataset",
    lifetime: "persistent",
    location: "cpu",
    optional: false,
    publish: false,
  },
  contourPoints: {
    name: "contourPoints",
    type: "vec4[]",
    scope: "dataset",
    lifetime: "persistent",
    location: "cpu",
    optional: false,
    publish: true,
  },
  contourMeta: {
    name: "contourMeta",
    type: "struct",
    scope: "dataset",
    lifetime: "persistent",
    location: "cpu",
    optional: false,
    publish: true,
  },
  cityLonLat: {
    name: "cityLonLat",
    type: "float2[]",
    scope: "dataset",
    lifetime: "persistent",
    location: "cpu",
    optional: false,
    publish: false,
  },
  cityContourIndex: {
    name: "cityContourIndex",
    type: "int32[]",
    scope: "dataset",
    lifetime: "persistent",
    location: "cpu",
    optional: false,
    publish: true,
  },
  spacing: {
    name: "spacing",
    type: "float",
    scope: "topology",
    lifetime: "persistent",
    location: "cpu",
    optional: false,
    publish: false,
  },
  countryMeshTopology: {
    name: "countryMeshTopology",
    type: "struct",
    scope: "topology",
    lifetime: "persistent",
    location: "cpu",
    optional: false,
    publish: true,
  },
} as const satisfies Record<string, ResourceRef>;
