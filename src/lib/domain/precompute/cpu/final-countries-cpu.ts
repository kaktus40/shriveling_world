import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import { finalizeCountryGeometry } from '../../../compute/shared/final-country-geometry';
import type { FinalCountries, ProjectionPair } from '../types';

function clampPercent(value: number): number {
	return Math.max(0, Math.min(100, value));
}

function projectionModeToIndex(mode: AppProjectionMode): number {
	switch (mode) {
		case 'none':
			return 0;
		case 'equirectangular':
			return 1;
		case 'Mercator':
			return 2;
		case 'Winkel':
			return 3;
		case 'Eckert':
			return 4;
		case 'vanDerGrinten':
			return 5;
		case 'conicEquidistant':
			return 6;
		default:
			return 0;
	}
}

/** Builds the final country geometry after the projection mix and extrusion are applied. */
export function computeFinalCountriesCpu(
	countryGeometries: readonly CountryRenderPreGeometry[],
	projectionStart: AppProjectionMode,
	projectionEnd: AppProjectionMode,
	projectionPercent: number,
	projectionStartSettings: ProjectionSettings,
	projectionEndSettings: ProjectionSettings,
	extrusionPercent: number,
	datasetKey = 'unknown',
): FinalCountries {
	const projection: ProjectionPair = {
		begin: projectionModeToIndex(projectionStart),
		end: projectionModeToIndex(projectionEnd),
		percent: projectionPercent,
	};
	const clampedExtrusionPercent = clampPercent(extrusionPercent);
	const extrusionHeightMeters = APP_COUNTRY_EXTRUSION_LIMIT_METERS * (clampedExtrusionPercent / 100);
	const totalVertexLength = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	const totalIndexLength = countryGeometries.reduce((sum, geometry) => sum + geometry.indexes.length, 0);
	const totalUvLength = countryGeometries.reduce((sum, geometry) => sum + geometry.uvs.length, 0);
	const countryVertexPositions = new Float32Array(totalVertexLength);
	const countryTriangleIndices = new Uint32Array(totalIndexLength);
	const countryUvCoordinates = new Float32Array(totalUvLength);
	let vertexOffset = 0;
	let indexOffset = 0;
	let uvOffset = 0;

	for (const geometry of countryGeometries) {
		const finalized = finalizeCountryGeometry({
			source: geometry,
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings,
			projectionEndSettings,
			extrusionPercent: clampedExtrusionPercent,
		});
		countryVertexPositions.set(finalized.positions, vertexOffset);
		countryUvCoordinates.set(finalized.uvs, uvOffset);
		for (let index = 0; index < finalized.indices.length; index += 1) {
			countryTriangleIndices[indexOffset + index] = (finalized.indices[index] ?? 0) + vertexOffset / 3;
		}
		vertexOffset += finalized.positions.length;
		indexOffset += finalized.indices.length;
		uvOffset += finalized.uvs.length;
	}

	return {
		datasetKey,
		projection,
		extrusionHeightMeters,
		countryVertexPositions,
		countryTriangleIndices,
		countryUvCoordinates,
	};
}
