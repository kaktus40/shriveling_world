/**
 * Ordered compute generator catalogue.
 * Lists profile-neutral manifests in dependency/pipeline order; L8 adds the
 * static geo generators and L9 adds static city matrices and the spiral KNN
 * base pool. Later lots append their manifests in lottery order.
 */
import type { GeneratorManifest } from "../contracts/manifest";
import { cityContourIndexManifest } from "./generators/city-contour-index";
import { contourNvectorsManifest } from "./generators/contour-nvectors";
import { countryTessellationManifest } from "./generators/country-tessellation";
import { coneLengthKnnBaseManifest } from "./generators/knn-base";
import { staticCityMatricesManifest } from "./generators/static-city-matrices";

/** Ordered generator manifests implemented so far. */
export const GENERATOR_CATALOG: readonly GeneratorManifest[] = [
  contourNvectorsManifest,
  cityContourIndexManifest,
  countryTessellationManifest,
  staticCityMatricesManifest,
  coneLengthKnnBaseManifest,
];

/**
 * Returns the ordered generator manifest catalog.
 * @returns Immutable manifest list in pipeline order.
 */
export function getGeneratorCatalog(): readonly GeneratorManifest[] {
  return GENERATOR_CATALOG;
}
