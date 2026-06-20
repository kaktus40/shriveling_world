import type { DatasetDiagnostic } from '../../data';
import type { BoundaryPrecompute } from '../../geojson';
import type { FinalCountryPrecompute } from '../types';
import type { ProjectionTransition } from '$lib/shared/math';

/** Finalizes country geometry after boundary clipping and projection selection. */
export function computeFinalCountryPrecomputeCpu(
	boundaryPrecompute: BoundaryPrecompute,
	_projection: ProjectionTransition = {
		start: 'none',
		end: 'none',
		percent: 0,
	},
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
