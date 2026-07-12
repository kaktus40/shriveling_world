import type { PreparedDataset } from '$lib/domain/data';
import {
	computeStaticTownPrecomputeCpu,
	computeDynamicTownPrecomputeForYearCpu,
	computeRawConePrecomputeCpu,
	CITY_PAIR_INVARIANT_STRIDE,
	type StaticTownPrecompute,
	type DynamicTownPrecompute,
	type RawConePrecompute,
	type ConeIntersectionOraclePrecompute,
} from '$lib/domain/precompute';
import { runCpuConeIntersectionStage } from '$lib/compute/cpu/cone';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import {
	buildFinalConeUvs,
	extractCitySummitsEcefFromMatrices,
	selectFinalConeRimSource,
	ecefToUv,
} from '$lib/compute/shared/final-cone-rim';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import { projectFlatVertices } from '$lib/compute/shared/projection';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '$lib/compute/shared/final-cone-geometry';
import { packCityMatricesColumns } from '$lib/compute/shared/final-cone-geometry';
import { createLazyConeCache, type LazyConeCache, type LazyCacheKey } from './lazy-cache';
import type { ConePipelineInput, ConePipelineOutput, ConePipeline } from './types';

const HALF_EARTH_CIRCUMFERENCE_METERS = Math.PI * EARTH_RADIUS_METERS;

// ── Static town cache (once per dataset) ───────────────────────────────────

const staticTownCache = new Map<string, StaticTownPrecompute>();

function getOrComputeStaticTown(preparedDataset: PreparedDataset): StaticTownPrecompute {
	const cached = staticTownCache.get(preparedDataset.datasetKey);
	if (cached) return cached;

	const staticTown = computeStaticTownPrecomputeCpu(preparedDataset, {
		sectorCount: 4,
		neighborLimit: 64,
	});
	staticTownCache.set(preparedDataset.datasetKey, staticTown);
	return staticTown;
}

function clearStaticTownCache(): void {
	staticTownCache.clear();
}

// ── Azimuth sample count cache ─────────────────────────────────────────────

const azimuthSampleCountCache = new Map<number, number>();

function azimuthSampleCountFromPrecision(angularPrecisionDeg: number): number {
	const cached = azimuthSampleCountCache.get(angularPrecisionDeg);
	if (cached) return cached;
	const count = Math.max(3, Math.round(360 / angularPrecisionDeg));
	azimuthSampleCountCache.set(angularPrecisionDeg, count);
	return count;
}

function clearAzimuthSampleCountCache(): void {
	azimuthSampleCountCache.clear();
}

// ── CPU geometry computation ───────────────────────────────────────────────

async function computeConesGeometryCpu(
	input: ConePipelineInput,
	staticTown: StaticTownPrecompute,
	dynamicTown: DynamicTownPrecompute,
	azimuthSampleCount: number,
	cityCount: number,
	lazyCache: LazyConeCache,
): Promise<{ finalConeGeometry: Float32Array; finalConeUvs: Float32Array }> {
	const { shape, coneLengthMeters, angularPrecisionDeg } = input;
	const attenuationRadians = input.attenuationRadians ?? 0.2617993878;

	const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
		shape,
		azimuthSampleCount,
		coneLengthMeters,
		...(shape === 'complex' ? { attenuationRadians } : {}),
	});

	const cacheKey: LazyCacheKey = {
		datasetKey: input.preparedDataset.datasetKey,
		year: input.year,
		angularPrecisionDeg,
	};
	const coneIntersections = await lazyCache.getOrCompute(cacheKey, () =>
		runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle'),
	);

	const citySummitsEcef = extractCitySummitsEcefFromMatrices(staticTown.cityNed2EcefMatrices, cityCount);
	const selectedRim = selectFinalConeRimSource(coneIntersections, rawCones.rawConeRimEcef, citySummitsEcef, input.restrictionMode);
	const scale = input.ecefToAppScale;

	const finalConeGeometry = new Float32Array(cityCount * azimuthSampleCount * 4);
	for (let ci = 0; ci < cityCount; ci++) {
		for (let si = 0; si < azimuthSampleCount; si++) {
			const offset = (ci * azimuthSampleCount + si) * 4;
			const rx = selectedRim[offset] ?? 0;
			const ry = selectedRim[offset + 1] ?? 0;
			const rz = selectedRim[offset + 2] ?? 0;
			finalConeGeometry[offset] = rx * scale;
			finalConeGeometry[offset + 1] = ry * scale;
			finalConeGeometry[offset + 2] = rz * scale;
			finalConeGeometry[offset + 3] = 1;
		}
	}

	const finalConeUvs = buildFinalConeUvs(cityCount, azimuthSampleCount, citySummitsEcef, selectedRim);

	return { finalConeGeometry, finalConeUvs };
}

// ── Compact pair invariants ──────────────────────────────────────────────────

function buildCompactPairInvariants(staticTown: StaticTownPrecompute): Float32Array {
	const cityCount = staticTown.cityNed2EcefMatrices.length / 16;
	const neighborLimit = staticTown.overlapCandidates.length / cityCount;
	const invariants = staticTown.cityPairInvariants;
	const candidates = staticTown.overlapCandidates;
	const compact = new Float32Array(cityCount * neighborLimit * 2);
	for (let cityA = 0; cityA < cityCount; cityA++) {
		const neighborStart = cityA * neighborLimit;
		for (let ni = 0; ni < neighborLimit; ni++) {
			const cityB = candidates[neighborStart + ni];
			if (cityB === 0xffffffff) continue;
			const pairOffset = (cityA * cityCount + cityB) * CITY_PAIR_INVARIANT_STRIDE;
			compact[(neighborStart + ni) * 2 + 0] = invariants[pairOffset + 0];
			compact[(neighborStart + ni) * 2 + 1] = invariants[pairOffset + 1];
		}
	}
	return compact;
}

// ── GPU geometry computation (T3: unified combined-raw-final path) ─────────

async function computeConesGeometryGpu(
	input: ConePipelineInput,
	gpuEngine: ConeGpuEngine,
	staticTown: StaticTownPrecompute,
	dynamicTown: DynamicTownPrecompute,
	azimuthSampleCount: number,
	cityCount: number,
	_lazyCache: LazyConeCache,
): Promise<{ finalConeGeometry: Float32Array; finalConeUvs: Float32Array }> {
	const { shape, coneLengthMeters, restrictionMode } = input;
	const attenuationRadians = input.attenuationRadians ?? 0.2617993878;

	const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
		shape,
		azimuthSampleCount,
		coneLengthMeters,
		...(shape === 'complex' ? { attenuationRadians } : {}),
	});

	const rayCount = cityCount * azimuthSampleCount;
	const tPays = input.tPays ?? new Float32Array(rayCount).fill(HALF_EARTH_CIRCUMFERENCE_METERS);
	const userScale = input.userScale ?? input.ecefToAppScale;
	const cityMatrices = packCityMatricesColumns(staticTown, cityCount);
	const restrictionModeIndex = encodeFinalConeRestrictionMode(restrictionMode);
	const neighborLimit = staticTown.overlapCandidates.length / cityCount;

	const uniforms: CombinedRawFinalInputUniforms = {
		cityCount,
		azimuthSampleCount,
		restrictionMode: restrictionModeIndex,
		coneLengthMeters,
		userScale,
		projectionStart: input.projectionStart,
		projectionEnd: input.projectionEnd,
		projectionPercent: input.projectionPercent,
		projectionStartSettings: input.projectionStartSettings,
		projectionEndSettings: input.projectionEndSettings,
	};

	await gpuEngine.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit);
	const coneIntersections = await gpuEngine.dispatchConeIntersections(
		cityMatrices,
		rawCones.rawConeRimEcef,
		staticTown.overlapCandidates,
		staticTown.overlapCandidateCounts,
		staticTown.cityPairInvariants,
	);

	await gpuEngine.prepareCombinedRawFinal(cityCount, azimuthSampleCount);
	return gpuEngine.dispatchCombinedRawFinal(
		rawCones.rawConeRimEcef,
		tPays,
		coneIntersections.tCones,
		cityMatrices,
		uniforms,
	);
}

// ── Pipeline factory ───────────────────────────────────────────────────────

export function createConePipeline(): ConePipeline {
	const lazyCache = createLazyConeCache();

	async function run(
		input: ConePipelineInput,
		gpuEngine?: ConeGpuEngine | null,
	): Promise<ConePipelineOutput> {
		const { preparedDataset, year, angularPrecisionDeg, shape, coneLengthMeters } = input;

		const cities = preparedDataset.cities;
		if (cities.length === 0) return { finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };

		const staticTown = getOrComputeStaticTown(preparedDataset);
		const dynamicTown = computeDynamicTownPrecomputeForYearCpu(preparedDataset, staticTown, year);
		const azimuthSampleCount = azimuthSampleCountFromPrecision(angularPrecisionDeg);
		const cityCount = Math.min(cities.length, staticTown.cityNed2EcefMatrices.length / 16);

		if (cityCount <= 0 || azimuthSampleCount <= 0) {
			return { finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		const result = gpuEngine
			? await computeConesGeometryGpu(input, gpuEngine, staticTown, dynamicTown, azimuthSampleCount, cityCount, lazyCache)
			: await computeConesGeometryCpu(input, staticTown, dynamicTown, azimuthSampleCount, cityCount, lazyCache);

		// Warm remaining years in the background (best-effort, CPU path)
		if (!gpuEngine) {
			lazyCache.prewarm(
				preparedDataset,
				staticTown,
				shape,
				azimuthSampleCount,
				coneLengthMeters,
				angularPrecisionDeg,
				year,
			);
		}

		return { finalConeGeometry: result.finalConeGeometry, finalConeUvs: result.finalConeUvs };
	}

	function dispose(): void {
		lazyCache.cancelWarming();
		lazyCache.clear();
		clearStaticTownCache();
		clearAzimuthSampleCountCache();
	}

	function invalidateIntersectionCache(): void {
		lazyCache.cancelWarming();
		lazyCache.clear();
	}

	return { run, dispose, invalidateIntersectionCache };
}
