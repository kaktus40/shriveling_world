/** Minimal projection mix contract shared by final display stages. */
export interface ProjectionMixContract {
	readonly begin: number;
	readonly end: number;
	readonly percent: number;
}

/** Computes the effective mix factor used by final display stages. */
export function computeProjectionMixFactor(projection: ProjectionMixContract): number {
	return projection.begin + ((projection.end - projection.begin) * projection.percent) / 100;
}

/** Applies the projection mix factor to a flat xyz buffer. */
export function projectFlatVertices(vertices: Float32Array, projection: ProjectionMixContract): Float32Array {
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
