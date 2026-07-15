import {
	computeConeIntersectionReferenceCpu,
	CITY_NED2ECEF_MATRIX_STRIDE,
	type ConeIntersectionReferencePrecompute,
	type ConeIntersectionStaticInput,
	type RawConePrecompute,
	type StaticTownPrecompute,
} from '../../domain/precompute';
import type { AppProjectionMode, ProjectionSettings as AppProjectionSettings } from '../../application/app/projection';
import { projectAppEcefPoint } from '../../application/app/projection';
import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import { buildFinalConeUvs, ecefToUv, extractCitySummitsEcefFromMatrices } from '../shared/final-cone-rim';

export type ComputeConeIntersectionStrategy = 'reference';

function buildConeIntersectionInput(staticTown: StaticTownPrecompute): ConeIntersectionStaticInput {
	const cityCount = staticTown.cityNed2EcefMatrices.length / CITY_NED2ECEF_MATRIX_STRIDE;
	return {
		cityCount,
		cityNed2EcefMatrices: staticTown.cityNed2EcefMatrices,
		neighborLimit: staticTown.overlapCandidates.length / cityCount,
		overlapCandidates: staticTown.overlapCandidates,
		overlapCandidateCounts: staticTown.overlapCandidateCounts,
	};
}

export function runCpuConeIntersectionStage(
	staticTown: StaticTownPrecompute,
	rawCones: RawConePrecompute,
	_dynamicTown: unknown,
	strategy: ComputeConeIntersectionStrategy,
	options?: {
		includeDebugMetadata?: boolean;
		stabilityLimit?: number;
		neighborLimit?: number;
	},
): ConeIntersectionReferencePrecompute {
	void strategy;
	void options;
	return computeConeIntersectionReferenceCpu(buildConeIntersectionInput(staticTown), rawCones);
}

export function computeCombinedRawFinalCpu(
	rawRimEcef: Float32Array,
	tPays: Float32Array,
	tCones: Float32Array,
	cityMatrices: Float32Array,
	uniforms: CombinedRawFinalInputUniforms,
): { finalConeGeometry: Float32Array; finalConeUvs: Float32Array } {
	const { cityCount, azimuthSampleCount, restrictionMode, userScale, projectionStart, projectionEnd, projectionPercent, projectionStartSettings, projectionEndSettings } = uniforms;
	const rayCount = cityCount * azimuthSampleCount;
	const finalConeGeometry = new Float32Array(rayCount * 4);
	const citySummitsEcef = extractCitySummitsEcefFromMatrices(cityMatrices, cityCount);
	const finalRimEcef = new Float32Array(rayCount * 4);

	for (let rayIndex = 0; rayIndex < rayCount; rayIndex += 1) {
		const rimOffset = rayIndex * 4;
		const rawX = rawRimEcef[rimOffset] ?? 0;
		const rawY = rawRimEcef[rimOffset + 1] ?? 0;
		const rawZ = rawRimEcef[rimOffset + 2] ?? 0;

		const cityIndex = Math.floor(rayIndex / azimuthSampleCount);
		const summitOffset = cityIndex * 3;
		const sx = citySummitsEcef[summitOffset] ?? 0;
		const sy = citySummitsEcef[summitOffset + 1] ?? 0;
		const sz = citySummitsEcef[summitOffset + 2] ?? 0;

		const dx = rawX - sx;
		const dy = rawY - sy;
		const dz = rawZ - sz;
		const length = Math.hypot(dx, dy, dz) || 1;
		const tRaw = length;

		const tPaysRay = tPays[rayIndex] ?? tRaw;
		const tConesRay = tCones[rayIndex] ?? tRaw;

		let tEffectif = tRaw;
		if (restrictionMode === 1) {
			tEffectif = Math.min(tRaw, tConesRay);
		} else if (restrictionMode === 2) {
			tEffectif = Math.min(tRaw, tPaysRay);
		} else if (restrictionMode === 3) {
			tEffectif = Math.min(tRaw, Math.min(tPaysRay, tConesRay));
		}

		const finalRimX = sx + (dx / length) * tEffectif;
		const finalRimY = sy + (dy / length) * tEffectif;
		const finalRimZ = sz + (dz / length) * tEffectif;

		finalRimEcef[rimOffset] = finalRimX;
		finalRimEcef[rimOffset + 1] = finalRimY;
		finalRimEcef[rimOffset + 2] = finalRimZ;
		finalRimEcef[rimOffset + 3] = 1;

		const projected = projectAppEcefPoint(
			finalRimX,
			finalRimY,
			finalRimZ,
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings,
			projectionEndSettings,
		);

		finalConeGeometry[rimOffset] = projected[0] * userScale;
		finalConeGeometry[rimOffset + 1] = projected[1] * userScale;
		finalConeGeometry[rimOffset + 2] = projected[2] * userScale;
		finalConeGeometry[rimOffset + 3] = 1;
	}

	const finalConeUvs = buildFinalConeUvs(cityCount, azimuthSampleCount, citySummitsEcef, finalRimEcef);

	return { finalConeGeometry, finalConeUvs };
}
