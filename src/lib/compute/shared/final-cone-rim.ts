import type {
	ConeIntersectionReferencePrecompute,
	FinalConeRestrictionMode,
	RawConePrecompute,
} from '$lib/domain/precompute';

/** Compute UV from ECEF (x, y, z) using spherical projection. */
export function ecefToUv(x: number, y: number, z: number): [number, number] {
	const radius = Math.hypot(x, y, z);
	if (radius <= 0) return [0.5, 0.5];
	const longitude = Math.atan2(-y, x);
	const latitude = Math.asin(Math.max(-1, Math.min(1, z / radius)));
	return [longitude / (2 * Math.PI) + 0.5, latitude / Math.PI + 0.5];
}

export function extractCitySummitsEcefFromMatrices(
	cityMatrices: Float32Array,
	cityCount: number,
): Float32Array {
	const summits = new Float32Array(cityCount * 3);
	for (let i = 0; i < cityCount; i += 1) {
		const matrixOffset = i * 16;
		summits[i * 3] = cityMatrices[matrixOffset + 12];
		summits[i * 3 + 1] = cityMatrices[matrixOffset + 13];
		summits[i * 3 + 2] = cityMatrices[matrixOffset + 14];
	}
	return summits;
}

export function reconstructFinalConeRimEcef(
	cityCount: number,
	azimuthSampleCount: number,
	citySummitsEcef: Float32Array,
	rawConeRimEcef: Float32Array,
	tDistances: Float32Array,
): Float32Array {
	const rim = new Float32Array(cityCount * azimuthSampleCount * 4);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const summitOffset = cityIndex * 3;
		const sx = citySummitsEcef[summitOffset] ?? 0;
		const sy = citySummitsEcef[summitOffset + 1] ?? 0;
		const sz = citySummitsEcef[summitOffset + 2] ?? 0;
		for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
			const rayIndex = cityIndex * azimuthSampleCount + sampleIndex;
			const offset = rayIndex * 4;
			const rawX = rawConeRimEcef[offset] ?? sx;
			const rawY = rawConeRimEcef[offset + 1] ?? sy;
			const rawZ = rawConeRimEcef[offset + 2] ?? sz;
			const dx = rawX - sx;
			const dy = rawY - sy;
			const dz = rawZ - sz;
			const length = Math.hypot(dx, dy, dz) || 1;
			const t = tDistances[rayIndex] ?? length;
			rim[offset] = sx + (dx / length) * t;
			rim[offset + 1] = sy + (dy / length) * t;
			rim[offset + 2] = sz + (dz / length) * t;
			rim[offset + 3] = 1;
		}
	}
	return rim;
}

function inferConeGridDimensions(
	citySummitsEcef: Float32Array,
	rawConeRimEcef: Float32Array,
): { readonly cityCount: number; readonly azimuthSampleCount: number } | null {
	const cityCount = Math.floor(citySummitsEcef.length / 3);
	if (cityCount <= 0) return null;
	const rayCount = rawConeRimEcef.length / 4;
	if (!Number.isInteger(rayCount) || rayCount <= 0 || rayCount % cityCount !== 0) return null;
	return { cityCount, azimuthSampleCount: rayCount / cityCount };
}

function buildCountryAndConesDistances(
	tPays: Float32Array,
	tCones: Float32Array,
	count: number,
): Float32Array {
	const distances = new Float32Array(count);
	for (let i = 0; i < count; i += 1) {
		const tPaysValue = tPays[i] ?? Number.POSITIVE_INFINITY;
		const tConesValue = tCones[i] ?? Number.POSITIVE_INFINITY;
		distances[i] = Math.min(tPaysValue, tConesValue);
	}
	return distances;
}

export function selectFinalConeRimSource(
	coneIntersections: ConeIntersectionReferencePrecompute | undefined,
	rawConeRimEcef: Float32Array,
	citySummitsEcef: Float32Array,
	tPays: Float32Array | undefined,
	restrictionMode: FinalConeRestrictionMode,
): Float32Array {
	if (restrictionMode === 'raw') {
		return rawConeRimEcef;
	}
	const dimensions = coneIntersections
		? {
			cityCount: coneIntersections.cityCount,
			azimuthSampleCount: coneIntersections.azimuthSampleCount,
		}
		: inferConeGridDimensions(citySummitsEcef, rawConeRimEcef);
	if (!dimensions) {
		return rawConeRimEcef;
	}
	if (restrictionMode === 'country-only') {
		if (!tPays) return rawConeRimEcef;
		return reconstructFinalConeRimEcef(
			dimensions.cityCount,
			dimensions.azimuthSampleCount,
			citySummitsEcef,
			rawConeRimEcef,
			tPays,
		);
	}
	if (!coneIntersections) {
		return rawConeRimEcef;
	}
	const tDistances = restrictionMode === 'cones-only'
		? coneIntersections.tCones
		: tPays
			? buildCountryAndConesDistances(
				tPays,
				coneIntersections.tCones,
				dimensions.cityCount * dimensions.azimuthSampleCount,
			)
			: undefined;
	if (!tDistances) {
		return rawConeRimEcef;
	}
	return reconstructFinalConeRimEcef(
		dimensions.cityCount,
		dimensions.azimuthSampleCount,
		citySummitsEcef,
		rawConeRimEcef,
		tDistances,
	);
}

export function buildFinalConeUvs(
	cityCount: number,
	azimuthSampleCount: number,
	citySummitsEcef: Float32Array,
	rimEcef: Float32Array,
): Float32Array {
	const uvs = new Float32Array(cityCount * (azimuthSampleCount + 1) * 2);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const summitOffset = cityIndex * 3;
		const [apexU, apexV] = ecefToUv(
			citySummitsEcef[summitOffset] ?? 0,
			citySummitsEcef[summitOffset + 1] ?? 0,
			citySummitsEcef[summitOffset + 2] ?? 0,
		);
		const baseUvOffset = cityIndex * (azimuthSampleCount + 1) * 2;
		uvs[baseUvOffset] = apexU;
		uvs[baseUvOffset + 1] = apexV;

		for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
			const rimOffset = cityIndex * azimuthSampleCount * 4 + sampleIndex * 4;
			const [rimU, rimV] = ecefToUv(
				rimEcef[rimOffset] ?? 0,
				rimEcef[rimOffset + 1] ?? 0,
				rimEcef[rimOffset + 2] ?? 0,
			);
			uvs[baseUvOffset + (sampleIndex + 1) * 2] = rimU;
			uvs[baseUvOffset + (sampleIndex + 1) * 2 + 1] = rimV;
		}
	}
	return uvs;
}
