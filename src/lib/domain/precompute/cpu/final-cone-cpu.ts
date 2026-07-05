import type { FinalConePrecompute, FinalConeRestrictionMode, RawConePrecompute } from '../types';
import type { ConeIntersectionOraclePrecompute } from '../types';

import { projectFlatVertices } from '../../../compute/shared/projection';
import type { ProjectionPair } from '../types';

/** Compute UV from ECEF (x, y, z) using spherical projection. */
export function ecefToUv(x: number, y: number, z: number): [number, number] {
	const radius = Math.hypot(x, y, z);
	if (radius <= 0) return [0.5, 0.5];
	const longitude = Math.atan2(-y, x);
	const latitude = Math.asin(Math.max(-1, Math.min(1, z / radius)));
	return [longitude / (2 * Math.PI) + 0.5, latitude / Math.PI + 0.5];
}

export function computeFinalConePrecomputeCpu(
	coneIntersections: ConeIntersectionOraclePrecompute | undefined,
	rawCones: RawConePrecompute | undefined,
	_earthRadiusMeters: number,
	/** City summit ECEF: cityCount * 3 floats. */
	citySummitsEcef: Float32Array,
	restrictionMode: FinalConeRestrictionMode = 'country-and-cones',
	projection: ProjectionPair = { begin: 0, end: 0, percent: 0 },
): FinalConePrecompute {
	const cityCount = coneIntersections?.cityCount ?? rawCones?.cityCount ?? 0;
	const azimuthSampleCount = coneIntersections?.azimuthSampleCount ?? rawCones?.azimuthSampleCount ?? 0;
	if (cityCount <= 0 || azimuthSampleCount <= 0) {
		return { cityCount: 0, azimuthSampleCount: 0, finalConeGeometryEcef: new Float32Array(0), finalConeUvs: new Float32Array(0) };
	}

	const selectedSource = getFinalConeSource(coneIntersections, rawCones, citySummitsEcef, restrictionMode);
	const finalConeGeometryEcef = projectFlatVertices(selectedSource, projection);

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
				finalConeGeometryEcef[rimOffset] ?? 0,
				finalConeGeometryEcef[rimOffset + 1] ?? 0,
				finalConeGeometryEcef[rimOffset + 2] ?? 0,
			);
			uvs[baseUvOffset + (sampleIndex + 1) * 2] = rimU;
			uvs[baseUvOffset + (sampleIndex + 1) * 2 + 1] = rimV;
		}
	}

	return { cityCount, azimuthSampleCount, finalConeGeometryEcef, finalConeUvs: uvs };
}

function getFinalConeSource(
	coneIntersections: ConeIntersectionOraclePrecompute | undefined,
	rawCones: RawConePrecompute | undefined,
	citySummitsEcef: Float32Array,
	restrictionMode: FinalConeRestrictionMode,
): Float32Array {
	const cityCount = coneIntersections?.cityCount ?? rawCones?.cityCount ?? 0;
	const azimuthSampleCount = coneIntersections?.azimuthSampleCount ?? rawCones?.azimuthSampleCount ?? 0;

	const reconstruct = (tCones: Float32Array): Float32Array => {
		const raw = rawCones?.rawConeRimEcef ?? new Float32Array(0);
		const rim = new Float32Array(cityCount * azimuthSampleCount * 4);
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			const summitOffset = cityIndex * 3;
			const sx = citySummitsEcef[summitOffset] ?? 0;
			const sy = citySummitsEcef[summitOffset + 1] ?? 0;
			const sz = citySummitsEcef[summitOffset + 2] ?? 0;
			for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
				const rayIndex = cityIndex * azimuthSampleCount + sampleIndex;
				const offset = rayIndex * 4;
				const rawX = raw[offset] ?? sx;
				const rawY = raw[offset + 1] ?? sy;
				const rawZ = raw[offset + 2] ?? sz;
				const dx = rawX - sx;
				const dy = rawY - sy;
				const dz = rawZ - sz;
				const length = Math.hypot(dx, dy, dz) || 1;
				const t = tCones[rayIndex] ?? length;
				rim[offset] = sx + (dx / length) * t;
				rim[offset + 1] = sy + (dy / length) * t;
				rim[offset + 2] = sz + (dz / length) * t;
				rim[offset + 3] = 1;
			}
		}
		return rim;
	};

	switch (restrictionMode) {
		case 'raw':
		case 'country-only':
			return rawCones?.rawConeRimEcef ?? new Float32Array(0);
		case 'cones-only':
		case 'country-and-cones':
		default:
			return coneIntersections ? reconstruct(coneIntersections.tCones) : rawCones?.rawConeRimEcef ?? new Float32Array(0);
	}
}
