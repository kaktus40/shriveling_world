/**
 * Ordered compute generator catalogue.
 * Lists profile-neutral manifests in dependency/pipeline order; L8 adds the
 * static geo generators, L9 adds static city matrices and the spiral KNN
 * base pool, and L10 adds annual tables, edge atlas, and border raycast.
 * Later lots append their manifests in lottery order.
 */
import type { GeneratorManifest } from "../contracts/manifest";
import { borderRaycastTpaysManifest } from "./generators/border-raycast-tpays";
import { cityContourIndexManifest } from "./generators/city-contour-index";
import { contourNvectorsManifest } from "./generators/contour-nvectors";
import { countryTessellationManifest } from "./generators/country-tessellation";
import { edgeTransportAtlasManifest } from "./generators/edge-transport-atlas";
import { coneLengthKnnBaseManifest } from "./generators/knn-base";
import { speedAlphaTableManifest } from "./generators/speed-alpha-table";
import { staticCityMatricesManifest } from "./generators/static-city-matrices";

/** Ordered generator manifests implemented so far. */
export const GENERATOR_CATALOG: readonly GeneratorManifest[] = [
  contourNvectorsManifest,
  cityContourIndexManifest,
  countryTessellationManifest,
  staticCityMatricesManifest,
  coneLengthKnnBaseManifest,
  speedAlphaTableManifest,
  edgeTransportAtlasManifest,
  borderRaycastTpaysManifest,
];

/**
 * Returns the ordered generator manifest catalog.
 * @returns Immutable manifest list in pipeline order.
 */
export function getGeneratorCatalog(): readonly GeneratorManifest[] {
  return GENERATOR_CATALOG;
}
