import type { PreparedDatasetWithTimeline } from '$lib/domain/data';
import {
	computeStaticTownPrecomputeCpu,
	computeDynamicTownPrecompute,
	CITY_PAIR_INVARIANT_STRIDE,
	type StaticTownPrecompute,
	type DynamicTownPrecompute,
} from '$lib/domain/precompute';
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
import type { ConePreparedDataset, ConePipelineInput, ConePipelineOutput, ConePipeline } from './types';

interface CachedConeState {
	readonly signature: string;
	readonly staticTown: StaticTownPrecompute;
	readonly annualDynamicTown: ReadonlyMap<number, DynamicTownPrecompute>;
	readonly cityMatrices: Float32Array;
	readonly compactPairInvariants: Float32Array;
	readonly cityCount: number;
	readonly neighborLimit: number;
}

function buildDatasetSignature(preparedDataset: ConePreparedDataset, neighborLimit: number): string {
	return [
		preparedDataset.datasetKey,
		preparedDataset.cities.length,
		preparedDataset.edges.length,
		preparedDataset.yearValues.length,
		neighborLimit,
	].join('|');
}

function computeStaticTownFallback(preparedDataset: ConePreparedDataset, neighborLimit: number): StaticTownPrecompute {
	return computeStaticTownPrecomputeCpu(preparedDataset, {
		sectorCount: 4,
		neighborLimit,
	});
}

function buildCompactPairInvariants(
	staticTown: StaticTownPrecompute,
	cityCount: number,
	neighborLimit: number,
): Float32Array {
	const compact = new Float32Array(cityCount * neighborLimit * 2);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const candidateCount = staticTown.overlapCandidateCounts[cityIndex] ?? 0;
		for (let candidateIndex = 0; candidateIndex < candidateCount; candidateIndex += 1) {
			const neighborIndex = staticTown.overlapCandidates[cityIndex * neighborLimit + candidateIndex] ?? 0;
			if (neighborIndex >= cityCount) continue;
			const sourceOffset = (cityIndex * cityCount + neighborIndex) * 4;
			const targetOffset = (cityIndex * neighborLimit + candidateIndex) * 2;
			compact[targetOffset + 0] = staticTown.cityPairInvariants[sourceOffset + 0] ?? 0;
			compact[targetOffset + 1] = staticTown.cityPairInvariants[sourceOffset + 1] ?? 0;
		}
	}
	return compact;
}

async function buildConeState(
	preparedDataset: ConePreparedDataset,
	neighborLimit: number,
	gpuEngine: ConeGpuEngine | null,
): Promise<CachedConeState> {
	const staticTown = gpuEngine
		? await gpuEngine.computeStaticTown(preparedDataset, 4, neighborLimit)
		: computeStaticTownFallback(preparedDataset, neighborLimit);
	const annualDynamicTown = computeDynamicTownPrecompute(
		preparedDataset,
		staticTown,
		preparedDataset.scientificTimeline,
	);
	const cityCount = Math.min(preparedDataset.cities.length, staticTown.cityNed2EcefMatrices.length / 16);
	return {
		signature: buildDatasetSignature(preparedDataset, neighborLimit),
		staticTown,
		annualDynamicTown,
		cityMatrices: packCityMatricesColumns(staticTown, cityCount),
		compactPairInvariants: buildCompactPairInvariants(staticTown, cityCount, neighborLimit),
		cityCount,
		neighborLimit,
	};
}

// ── GPU geometry computation (T3: unified combined-raw-final path) ─────────

async function computeConesGeometry(
	input: ConePipelineInput,
	preparedDataset: ConePreparedDataset,
	staticTown: StaticTownPrecompute,
	dynamicTown: DynamicTownPrecompute,
	azimuthSampleCount: number,
	cityCount: number,
	gpuEngine: ConeGpuEngine | null,
): Promise<{ finalConeGeometry: Float32Array; finalConeUvs: Float32Array }> {
	const { coneLengthMeters, restrictionMode } = input;
	const attenuationRadians = input.attenuationRadians ?? 0.2617993878;

	if (!gpuEngine) {
		throw new Error('Cone pipeline requires a GPU engine');
	}
	await gpuEngine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, attenuationRadians);

	const rayCount = cityCount * azimuthSampleCount;
	if (
		preparedDataset.cityContourIndexes === undefined ||
		preparedDataset.countryContourNVectorBuffer === undefined ||
		preparedDataset.countryContourOffsets === undefined ||
		preparedDataset.countryContourSizes === undefined
	) {
		throw new Error('Cone pipeline requires country contour buffers for Tpays generation');
	}
	const tPays = await gpuEngine.dispatchTpays({
		preparedDataset,
		cityContourIndexes: preparedDataset.cityContourIndexes,
		countryContourNVectorBuffer: preparedDataset.countryContourNVectorBuffer,
		countryContourOffsets: preparedDataset.countryContourOffsets,
		countryContourSizes: preparedDataset.countryContourSizes,
		azimuthSampleCount,
	});
	const userScale = input.userScale;
	const cityMatrices = packCityMatricesColumns(staticTown, cityCount);
	const restrictionModeIndex = encodeFinalConeRestrictionMode(restrictionMode);
	const neighborLimit = staticTown.overlapCandidates.length / cityCount;
	const compactPairInvariants = buildCompactPairInvariants(staticTown, cityCount, neighborLimit);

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

	const coneIntersections = await gpuEngine.dispatchConeIntersections(
		cityMatrices,
		undefined,
		staticTown.overlapCandidates,
		staticTown.overlapCandidateCounts,
		compactPairInvariants,
	);

	return gpuEngine.dispatchCombinedRawFinal(
		undefined,
		tPays,
		coneIntersections.tCones,
		cityMatrices,
		uniforms,
	);
}

// ── Pipeline factory ───────────────────────────────────────────────────────

export function createConePipeline(): ConePipeline {
	let cachedState: CachedConeState | null = null;
	let cachedGpuEngine: ConeGpuEngine | null = null;
	let cachedRawSignature: string | null = null;
	let cachedIntersectionSignature: string | null = null;
	let cachedCombinedSignature: string | null = null;

	async function ensureStateAsync(preparedDataset: ConePreparedDataset, neighborLimit: number, gpuEngine: ConeGpuEngine | null): Promise<CachedConeState> {
		const signature = buildDatasetSignature(preparedDataset, neighborLimit);
		if (cachedState && cachedState.signature === signature) {
			return cachedState;
		}
		cachedState = await buildConeState(preparedDataset, neighborLimit, gpuEngine);
		return cachedState;
	}

	async function ensureGpuPreparation(
		gpuEngine: ConeGpuEngine,
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
	): Promise<void> {
		if (cachedGpuEngine && cachedGpuEngine !== gpuEngine) {
			cachedGpuEngine.dispose();
			cachedGpuEngine = null;
			cachedRawSignature = null;
			cachedIntersectionSignature = null;
			cachedCombinedSignature = null;
		}

		const rawSignature = [gpuEngine.profile, cityCount, azimuthSampleCount].join('|');
		if (cachedGpuEngine !== gpuEngine || cachedRawSignature !== rawSignature) {
			await gpuEngine.prepareRawCones(cityCount, azimuthSampleCount);
			cachedRawSignature = rawSignature;
		}

		const intersectionSignature = [
			gpuEngine.profile,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
		].join('|');
		if (cachedGpuEngine !== gpuEngine || cachedIntersectionSignature !== intersectionSignature) {
			await gpuEngine.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, {
				algorithmMode: 1,
			});
			cachedIntersectionSignature = intersectionSignature;
		}

		const combinedSignature = [gpuEngine.profile, cityCount, azimuthSampleCount].join('|');
		if (cachedGpuEngine !== gpuEngine || cachedCombinedSignature !== combinedSignature) {
			await gpuEngine.prepareCombinedRawFinal(cityCount, azimuthSampleCount);
			cachedCombinedSignature = combinedSignature;
		}

		cachedGpuEngine = gpuEngine;
	}

	async function run(
		input: ConePipelineInput,
		gpuEngine?: ConeGpuEngine | null,
	): Promise<ConePipelineOutput> {
		const { preparedDataset, year, angularPrecisionDeg } = input;
		const neighborLimit = input.neighborLimit ?? 64;

		const state = await ensureStateAsync(preparedDataset, neighborLimit, gpuEngine ?? null);
		const cities = preparedDataset.cities;
		if (cities.length === 0) return { finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };

		const dynamicTown = state.annualDynamicTown.get(year);
		if (!dynamicTown) {
			throw new Error(`Cone pipeline has no dynamic-town data for year ${year}.`);
		}
		const azimuthSampleCount = Math.max(3, Math.round(360 / angularPrecisionDeg));
		const cityCount = state.cityCount;

		if (cityCount <= 0 || azimuthSampleCount <= 0) {
			return { finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		if (gpuEngine) {
			await ensureGpuPreparation(gpuEngine, cityCount, azimuthSampleCount, state.neighborLimit);
		}
	const result = await computeConesGeometry(input, preparedDataset, state.staticTown, dynamicTown, azimuthSampleCount, cityCount, gpuEngine ?? null);

		return { finalConeGeometry: result.finalConeGeometry, finalConeUvs: result.finalConeUvs };
	}

	function dispose(): void {
		cachedGpuEngine?.dispose();
		cachedGpuEngine = null;
		cachedRawSignature = null;
		cachedIntersectionSignature = null;
		cachedCombinedSignature = null;
		cachedState = null;
	}

	function invalidateIntersectionCache(): void {
		cachedIntersectionSignature = null;
		cachedCombinedSignature = null;
	}

	return { run, dispose, invalidateIntersectionCache };
}
