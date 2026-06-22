import type { CountryRenderPreGeometry } from '../../domain/geojson';
import {
	DEFAULT_PROJECTION_SETTINGS,
	projectGeographicPoint,
	type ProjectionTransition,
	type ProjectionMode,
	projectionModeToIndex,
} from '$lib/shared/math';

/**
 * Normalizes an optional projection transition by filling the default cartographic transition contract.
 */
export function normalizeProjectionTransition(
	projection?: Partial<ProjectionTransition>,
): ProjectionTransition {
	return {
		start: projection?.start ?? 'none',
		end: projection?.end ?? 'none',
		percent: projection?.percent ?? 0,
		settings: projection?.settings,
		startSettings: projection?.startSettings ?? projection?.settings ?? DEFAULT_PROJECTION_SETTINGS,
		endSettings: projection?.endSettings ?? projection?.settings ?? DEFAULT_PROJECTION_SETTINGS,
	};
}

/** Converts one projection mode to the shader-friendly dense index used by the final-country kernels. */
export function projectionTransitionModeToIndex(mode: ProjectionMode): number {
	return projectionModeToIndex(mode);
}

/** Flattens a list of country geometries to one vertex buffer. */
export function flattenCountryVertices(geometries: readonly CountryRenderPreGeometry[]): Float32Array {
	const totalLength = geometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	const flattened = new Float32Array(Math.max(totalLength, 1));
	let offset = 0;
	for (const geometry of geometries) {
		flattened.set(geometry.vertices, offset);
		offset += geometry.vertices.length;
	}
	return flattened.subarray(0, totalLength);
}

/** Projects one flattened country vertex buffer through the requested projection transition. */
export function projectCountryVertices(vertices: Float32Array, projection: ProjectionTransition): Float32Array {
	const projected = new Float32Array(vertices.length);
	for (let offset = 0; offset < vertices.length; offset += 3) {
		const [x, y, z] = projectGeographicPoint(
			vertices[offset],
			vertices[offset + 1],
			vertices[offset + 2],
			projection,
		);
		projected[offset] = x;
		projected[offset + 1] = y;
		projected[offset + 2] = z;
	}
	return projected;
}

/** Rebuilds the country geometry list from one flattened projected vertex buffer. */
export function rebuildCountryGeometries(
	sourceGeometries: readonly CountryRenderPreGeometry[],
	projectedVertices: Float32Array,
): CountryRenderPreGeometry[] {
	const geometries: CountryRenderPreGeometry[] = [];
	let vertexOffset = 0;
	for (const geometry of sourceGeometries) {
		const vertexLength = geometry.vertices.length;
		geometries.push({
			...geometry,
			vertices: projectedVertices.slice(vertexOffset, vertexOffset + vertexLength),
			uvs: new Float32Array(geometry.uvs),
			indexes: new Uint32Array(geometry.indexes),
		});
		vertexOffset += vertexLength;
	}
	return geometries;
}
