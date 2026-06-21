import type { DatasetDiagnostic } from '../../data';
import type { BoundaryPrecompute } from '../../geojson';
import type { FinalCountryPrecompute } from '../types';

/** Finalizes country geometry after boundary clipping. */
export function computeFinalCountryPrecomputeCpu(
	boundaryPrecompute: BoundaryPrecompute,
): FinalCountryPrecompute {
	const diagnostics: DatasetDiagnostic[] = [];
	const countryGeometries = boundaryPrecompute.countryGeometries.map((geometry) => {
		return {
			...geometry,
			vertices: new Float32Array(geometry.vertices),
			uvs: new Float32Array(geometry.uvs),
			indexes: new Uint32Array(geometry.indexes),
		};
	});

	return {
		countryCount: countryGeometries.length,
		countryGeometries,
		diagnostics,
	};
}
