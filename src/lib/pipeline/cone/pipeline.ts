import type { PreparedDataset } from '$lib/domain/data';
import {
	computeStaticTownPrecomputeCpu,
	computeDynamicTownPrecomputeForYearCpu,
	computeRawConePrecomputeCpu,
	ecefToUv,
	CITY_PAIR_INVARIANT_STRIDE,
	type StaticTownPrecompute,
	type DynamicTownPrecompute,
	type RawConePrecompute,
	type ConeIntersectionOraclePrecompute,
} from '$lib/domain/precompute';
import { runCpuConeIntersectionStage } from '$lib/compute/cpu/cone';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { ConeFinalizationInputUniforms } from '$lib/compute/shared/final-cone-geometry';
import { packCityMatricesColumns } from '$lib/compute/shared/final-cone-geometry';
import { createLazyConeCache, type LazyConeCache, type LazyCacheKey } from './lazy-cache';
import type { ConePipelineInput, ConePipelineOutput, ConePipeline } from './types';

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

// ── ECEF summit extraction ──────────────────────────────────────────────────

function extractCitySummitsEcef(staticTown: StaticTownPrecompute, cityCount: number): Float32Array {
	const m = staticTown.cityNed2EcefMatrices;
	const summits = new Float32Array(cityCount * 3);
	for (let i = 0; i < cityCount; i++) {
		const matrixOffset = i * 16;
		summits[i * 3] = m[matrixOffset + 12];
		summits[i * 3 + 1] = m[matrixOffset + 13];
		summits[i * 3 + 2] = m[matrixOffset + 14];
	}
	return summits;
}

// ── UV buffer builder ──────────────────────────────────────────────────────

function buildFinalConeUvs(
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

// ── Rim source selector ────────────────────────────────────────────────────

function selectConeRimSource(
	coneIntersections: ConeIntersectionOraclePrecompute,
	rawConeRimEcef: Float32Array,
	citySummitsEcef: Float32Array,
	restrictionMode: ConePipelineInput['restrictionMode'],
): Float32Array {
	const cityCount = coneIntersections.cityCount;
	const azimuthSampleCount = coneIntersections.azimuthSampleCount;
	const reconstruct = (tCones: Float32Array): Float32Array => {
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
			return rawConeRimEcef;
		case 'cones-only':
		case 'country-and-cones':
		default:
			return reconstruct(coneIntersections.tCones);
	}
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

	const citySummitsEcef = extractCitySummitsEcef(staticTown, cityCount);
	const selectedRim = selectConeRimSource(coneIntersections, rawCones.rawConeRimEcef, citySummitsEcef, input.restrictionMode);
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

// ── GPU geometry computation ───────────────────────────────────────────────

async function computeConesGeometryGpu(
	input: ConePipelineInput,
	gpuEngine: ConeGpuEngine,
	staticTown: StaticTownPrecompute,
	dynamicTown: DynamicTownPrecompute,
	azimuthSampleCount: number,
	cityCount: number,
): Promise<{ finalConeGeometry: Float32Array; finalConeUvs: Float32Array }> {
	const { shape, coneLengthMeters, restrictionMode } = input;
	const cityMatrices = packCityMatricesColumns(staticTown, cityCount);
	const restrictionModeIndex = encodeFinalConeRestrictionMode(restrictionMode);

	const finalUniforms: ConeFinalizationInputUniforms = {
		cityCount,
		azimuthSampleCount,
		restrictionMode: restrictionModeIndex,
		projectionStart: input.projectionStart,
		projectionEnd: input.projectionEnd,
		projectionPercent: input.projectionPercent,
		projectionStartSettings: input.projectionStartSettings,
		projectionEndSettings: input.projectionEndSettings,
	};

	// Common link data and alpha params for raw-cones stages
	const { roadAlpha, citiesDict, cityLinks } = dynamicTown;
	const attenuationRadians = input.attenuationRadians ?? 0.2617993878; // default 15°

	// Path A: single-pass combined raw+final (raw restriction only, no intersections needed)
	if (
		gpuEngine.dispatchCombinedRawFinal &&
		shape === 'road' &&
		(restrictionMode === 'raw' || restrictionMode === 'country-only')
	) {
		await gpuEngine.prepareCombinedRawFinal!(cityCount, azimuthSampleCount, coneLengthMeters);
		return gpuEngine.dispatchCombinedRawFinal!(cityMatrices, roadAlpha, citiesDict, cityLinks, attenuationRadians, finalUniforms);
	}

	// Path C: full fast pipeline (GPU-resident, 1 readback — best)
	if (gpuEngine.dispatchRoadConePipeline && shape === 'road') {
		const cityPairInvariants = buildCompactPairInvariants(staticTown);
		const gpuOutput = await gpuEngine.dispatchRoadConePipeline({
			cityCount,
			azimuthSampleCount,
			coneLengthMeters,
			neighborLimit: staticTown.overlapCandidates.length / cityCount,
			cityMatrices,
			roadAlpha,
			citiesDict,
			cityLinks,
			attenuationRadians,
			overlapCandidates: staticTown.overlapCandidates,
			overlapCandidateCounts: staticTown.overlapCandidateCounts,
			cityPairInvariants,
			restrictionMode: restrictionModeIndex,
			finalUniforms,
		});
		return gpuOutput;
	}

	// Path B: combined raw+intersections single pass, then final stage (2 readbacks)
	if (gpuEngine.dispatchCombinedRawIntersections && shape === 'road') {
		const neighborLimit = staticTown.overlapCandidates.length / cityCount;
		const cityPairInvariants = buildCompactPairInvariants(staticTown);
		await gpuEngine.prepareCombinedRawIntersections!(cityCount, azimuthSampleCount, coneLengthMeters, neighborLimit);
		const combinedOutput = await gpuEngine.dispatchCombinedRawIntersections!(
			cityMatrices,
			roadAlpha,
			citiesDict,
			cityLinks,
			attenuationRadians,
			staticTown.overlapCandidates,
			staticTown.overlapCandidateCounts,
			cityPairInvariants,
		);

		const coneRimEcef: Float32Array = combinedOutput.rawConeRimEcef ?? new Float32Array(0);
		const selectedRim = selectConeRimSource(
			{ cityCount, azimuthSampleCount, tCones: combinedOutput.tCones } as ConeIntersectionOraclePrecompute,
			coneRimEcef,
			extractCitySummitsEcef(staticTown, cityCount),
			restrictionMode,
		);

		await gpuEngine.prepareFinalCones(cityCount, azimuthSampleCount, combinedOutput.tCones, coneRimEcef, cityMatrices);
		const gpuOutput = await gpuEngine.dispatchFinalCones(restrictionModeIndex, finalUniforms);

		if (gpuOutput.finalConeUvs.length > 0) return gpuOutput;

		const citySummitsEcef = extractCitySummitsEcef(staticTown, cityCount);
		const finalConeUvs = buildFinalConeUvs(cityCount, azimuthSampleCount, citySummitsEcef, selectedRim);
		return { finalConeGeometry: gpuOutput.finalConeGeometry, finalConeUvs };
	}

	// Path D: staged GPU (separate raw → intersections → final, 3 readbacks)
	{
		await gpuEngine.prepareRawCones(cityCount, azimuthSampleCount, coneLengthMeters);
		const rawOutput = await gpuEngine.dispatchRawCones(cityMatrices, roadAlpha, citiesDict, cityLinks, attenuationRadians);

		const cityPairInvariants = buildCompactPairInvariants(staticTown);
		await gpuEngine.prepareConeIntersections(
			cityCount,
			azimuthSampleCount,
			staticTown.overlapCandidates.length / cityCount,
		);
		const intersectionOutput = await gpuEngine.dispatchConeIntersections(
			cityMatrices,
			rawOutput.rawConeRimEcef,
			staticTown.overlapCandidates,
			staticTown.overlapCandidateCounts,
			cityPairInvariants,
		);

		const selectedRim =
			restrictionMode === 'raw' || restrictionMode === 'country-only'
				? rawOutput.rawConeRimEcef
				: selectConeRimSource(
					{ cityCount, azimuthSampleCount, tCones: intersectionOutput.tCones } as ConeIntersectionOraclePrecompute,
					rawOutput.rawConeRimEcef,
					extractCitySummitsEcef(staticTown, cityCount),
					restrictionMode,
				);

		await gpuEngine.prepareFinalCones(
			cityCount,
			azimuthSampleCount,
			intersectionOutput.tCones,
			rawOutput.rawConeRimEcef,
			cityMatrices,
		);
		const gpuOutput = await gpuEngine.dispatchFinalCones(restrictionModeIndex, finalUniforms);

		if (gpuOutput.finalConeUvs.length > 0) return gpuOutput;

		const citySummitsEcef = extractCitySummitsEcef(staticTown, cityCount);
		const finalConeUvs = buildFinalConeUvs(cityCount, azimuthSampleCount, citySummitsEcef, selectedRim);
		return { finalConeGeometry: gpuOutput.finalConeGeometry, finalConeUvs };
	}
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
			? await computeConesGeometryGpu(input, gpuEngine, staticTown, dynamicTown, azimuthSampleCount, cityCount)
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
