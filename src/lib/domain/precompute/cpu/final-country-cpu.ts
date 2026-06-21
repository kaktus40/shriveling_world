import type { DatasetDiagnostic } from '../../data';
import type { BoundaryPrecompute } from '../../geojson';
import type { FinalCountryPrecompute } from '../types';
import { projectGeographicPoint, type ProjectionTransition } from '$lib/shared/math';

/**
 * Finalizes country geometry after boundary clipping and projection selection.
 *
 * Country meshes are emitted in the display projection space selected by the
 * current compute boundary so Babylon can consume the vertices directly.
 */
export function computeFinalCountryPrecomputeCpu(
	boundaryPrecompute: BoundaryPrecompute,
	projection: ProjectionTransition = {
		start: 'none',
		end: 'none',
		percent: 0,
	},
): FinalCountryPrecompute {
	const diagnostics: DatasetDiagnostic[] = [];
	const countryGeometries = boundaryPrecompute.countryGeometries.map((geometry) => {
		const projectedVertices = new Float32Array(geometry.vertices.length);
		for (let offset = 0; offset < geometry.vertices.length; offset += 3) {
			const [x, y, z] = projectGeographicPoint(
				geometry.vertices[offset],
				geometry.vertices[offset + 1],
				geometry.vertices[offset + 2],
				projection,
			);
			projectedVertices[offset] = x;
			projectedVertices[offset + 1] = y;
			projectedVertices[offset + 2] = z;
		}

		return {
			...geometry,
			vertices: projectedVertices,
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
