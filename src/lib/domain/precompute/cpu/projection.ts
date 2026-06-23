import type { ProjectionPair } from '../types';

/** Computes the effective mix factor used by final display stages. */
export function computeProjectionMixFactor(projection: ProjectionPair): number {
	return projection.begin + ((projection.end - projection.begin) * projection.percent) / 100;
}

/** Applies the projection mix factor to a flat xyz buffer. */
export function projectFlatVertices(vertices: Float32Array, projection: ProjectionPair): Float32Array {
	const factor = computeProjectionMixFactor(projection);
	const result = new Float32Array(vertices.length);
	for (let index = 0; index < vertices.length; index += 3) {
		const x = vertices[index] ?? 0;
		const y = vertices[index + 1] ?? 0;
		const z = vertices[index + 2] ?? 0;
		result[index] = x * factor;
		result[index + 1] = y * factor;
		result[index + 2] = z * factor;
	}
	return result;
}

