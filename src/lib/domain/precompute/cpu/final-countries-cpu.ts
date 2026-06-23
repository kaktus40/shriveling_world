import type { CountryGeometryInput, FinalCountriesPrecompute, ProjectionPair } from '../types';
import { projectFlatVertices } from '../../../compute/shared/projection';

/** Builds the final country geometry after the projection mix and extrusion are applied. */
export function computeFinalCountriesPrecomputeCpu(
	input: CountryGeometryInput,
	projection: ProjectionPair,
	extrusionHeightMeters: number,
	datasetKey = 'unknown',
): FinalCountriesPrecompute {
	const countryVertexPositions = projectFlatVertices(input.countryVertexPositions, projection);
	for (let index = 2; index < countryVertexPositions.length; index += 3) {
		countryVertexPositions[index] = (countryVertexPositions[index] ?? 0) + extrusionHeightMeters;
	}

	return {
		datasetKey,
		projection,
		extrusionHeightMeters,
		countryVertexPositions,
		countryTriangleIndices: input.countryTriangleIndices,
		countryUvCoordinates: input.countryUvCoordinates,
	};
}
