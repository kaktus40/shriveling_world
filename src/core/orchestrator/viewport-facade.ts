/**
 * @module src/core/orchestrator/viewport-facade
 * Core-owned facade exposing scene/UI packing, projection, and benchmark helpers
 * so `src/ui/` never imports directly from `src/compute/` or `src/geometry/`.
 */

export { packTopologyVerticesToLonLat } from "../../compute/generators/country-extrusion/generator.js";
export {
  blendEcefPoint,
  projectLonLatHeight,
} from "../../geometry/projections.js";
export type { CountryMeshTopology } from "../../geometry/spherical.js";
