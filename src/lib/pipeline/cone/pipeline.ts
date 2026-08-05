import { ReplayCoordinator } from '$lib/compute/core/replay-coordinator';
import {
	buildDynamicTownTopology,
	buildDynamicTownPrecomputeForYear,
	buildAnnualEdgeSamplesForPreparedDataset,
	type StaticTownPrecompute,
	type DynamicTownPrecompute,
	type AnnualEdgeSamples,
} from '$lib/domain/precompute';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import { MAX_CONE_LENGTH_METERS } from '$lib/compute/shared/constants';
import type { ConeGpuConeIntersectionsOutput, ConeGpuEngine, ConeGpuRawConesOutput } from '$lib/compute/backends/cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '$lib/compute/shared/final-cone-geometry';
import { packCityMatricesColumns } from '$lib/compute/shared/final-cone-geometry';
import type { ConePreparedDataset, ConePipelineInput, ConePipelineOutput, ConePipeline } from './types';
import { createAnnualCache, type AnnualCache } from '$lib/application/app/annual-cache';
import { createRawConesCache, type RawConesCache } from '$lib/application/app/raw-cones-cache';

interface CachedConeState {
	readonly signature: string;
	readonly staticTown: StaticTownPrecompute;
	readonly annualDynamicTown: AnnualCache<DynamicTownPrecompute>;
	readonly annualEdgeSamples: AnnualCache<AnnualEdgeSamples>;
	readonly cityMatrices: Float32Array;
	readonly cityCount: number;
	readonly neighborLimit: number;
	readonly sectorCount: number;
	annualPriorityYear: number | null;
}

function buildRawConesCacheSignature(
	preparedDataset: ConePreparedDataset,
	profile: ConeGpuEngine['profile'],
	neighborLimit: number,
	azimuthSampleCount: number,
	attenuationRadians: number,
): string {
	return [
		preparedDataset.datasetKey,
		preparedDataset.cities.length,
		preparedDataset.edges.length,
		preparedDataset.yearValues.join(','),
		profile,
		neighborLimit,
		azimuthSampleCount,
		attenuationRadians,
	].join('|');
}

function buildTopologySignature(preparedDataset: ConePreparedDataset, sectorCount: number): string {
	return [
		preparedDataset.datasetKey,
		preparedDataset.cities.length,
		preparedDataset.edges.length,
		preparedDataset.yearValues.join(','),
		sectorCount,
	].join('|');
}

function buildDatasetSignature(preparedDataset: ConePreparedDataset, sectorCount: number, neighborLimit: number): string {
	return [buildTopologySignature(preparedDataset, sectorCount), neighborLimit].join('|');
}

function buildEmptyAnnualEdgeSamples(): AnnualEdgeSamples {
	return {
		curves: {
			curveEdgePairs: new Uint32Array(0),
			curveTransportModeCodes: new Uint32Array(0),
			curveControlPointsEcef: new Float32Array(0),
			thetaRadians: new Float32Array(0),
			modelledSpeedKph: new Float32Array(0),
			speedRatio: new Float32Array(0),
		},
		cones: {
			cityEdgeOffsets: new Uint32Array(0),
			cityEdgeCounts: new Uint32Array(0),
			edgeDestinationCityIndexes: new Uint32Array(0),
			edgeTransportModeCodes: new Uint32Array(0),
			edgeAzimuthRadians: new Float32Array(0),
			edgeAlphaRadians: new Float32Array(0),
		},
	};
}

function disposeConeState(state: CachedConeState | null): void {
	state?.annualDynamicTown.dispose();
	state?.annualEdgeSamples.dispose();
}

async function buildConeState(
	preparedDataset: ConePreparedDataset,
	neighborLimit: number,
	sectorCount: number,
	gpuEngine: ConeGpuEngine,
	priorityYear: number | null,
): Promise<CachedConeState> {
	const staticTown = await gpuEngine.computeStaticTown(preparedDataset, sectorCount, neighborLimit);
	const dynamicTownTopology = buildDynamicTownTopology(preparedDataset, staticTown);
	const annualDynamicTown = createAnnualCache<DynamicTownPrecompute>(async (year: number) => {
		const yearlyData = preparedDataset.scientificTimeline.yearlyData.get(year);
		if (!yearlyData) {
			throw new Error(`Cone pipeline has no dynamic-town data for year ${year}.`);
		}
		return buildDynamicTownPrecomputeForYear(dynamicTownTopology, preparedDataset, year, yearlyData.roadAlpha);
	});
	annualDynamicTown.schedule(preparedDataset.scientificTimeline.years, priorityYear);
	const annualEdgeSamples = createAnnualCache<AnnualEdgeSamples>(async (year: number) => {
		const yearlySamples = buildAnnualEdgeSamplesForPreparedDataset(preparedDataset, staticTown, year);
		return yearlySamples ?? buildEmptyAnnualEdgeSamples();
	});
	annualEdgeSamples.schedule(preparedDataset.scientificTimeline.years, priorityYear);
	const cityCount = Math.min(preparedDataset.cities.length, staticTown.cityNed2EcefMatrices.length / 16);
	return {
		signature: buildDatasetSignature(preparedDataset, sectorCount, neighborLimit),
		staticTown,
		annualDynamicTown,
		annualEdgeSamples,
		cityMatrices: packCityMatricesColumns(staticTown, cityCount),
		cityCount,
		neighborLimit,
		sectorCount,
		annualPriorityYear: priorityYear,
	};
}

// ── GPU geometry computation (T3: unified final-cones path) ───────────────

async function computeConesGeometry(
	input: ConePipelineInput,
	preparedDataset: ConePreparedDataset,
	state: CachedConeState,
	azimuthSampleCount: number,
	gpuEngine: ConeGpuEngine | null,
	rawCones: ConeGpuRawConesOutput,
): Promise<ConePipelineOutput> {
	if (!gpuEngine) {
		throw new Error('Cone pipeline requires a GPU engine');
	}
	const { coneLengthMeters, restrictionMode } = input;
	const attenuationRadians = input.attenuationRadians ?? 0.2617993878;
	const stabilityLimit = input.stabilityLimit ?? 32;

	if (state.cityCount <= 0) {
		return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
	}
	const tPays = await gpuEngine.dispatchTpays({
		preparedDataset,
		cityContourIndexes: preparedDataset.cityContourIndexes ?? new Int32Array(0),
		countryContourNVectorBuffer: preparedDataset.countryContourNVectorBuffer ?? new Float32Array(0),
		countryContourOffsets: preparedDataset.countryContourOffsets ?? new Int32Array(0),
		countryContourSizes: preparedDataset.countryContourSizes ?? new Int32Array(0),
		azimuthSampleCount,
	});
	const userScale = input.userScale;
	const cityMatrices = state.cityMatrices;
	const restrictionModeIndex = encodeFinalConeRestrictionMode(restrictionMode);
	const uniforms: CombinedRawFinalInputUniforms = {
		cityCount: state.cityCount,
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

	const coneIntersections: ConeGpuConeIntersectionsOutput = await gpuEngine.dispatchConeIntersections(
		cityMatrices,
		rawCones,
		state.staticTown.overlapCandidates,
		state.staticTown.overlapCandidateCounts,
		{
			stabilityLimit,
			mode: 'native',
		},
	);
	if (coneIntersections.kind !== 'native') {
		throw new Error('Cone pipeline expected native cone-intersections output');
	}

	return gpuEngine.dispatchFinalCones(
		rawCones,
		tPays,
		coneIntersections,
		cityMatrices,
		uniforms,
		{ mode: 'native' },
	);
}

// ── Pipeline factory ───────────────────────────────────────────────────────

export function createConePipeline(): ConePipeline {
	let disposed = false;
	const coordinator = new ReplayCoordinator(async (data: { input: ConePipelineInput, gpuEngine: ConeGpuEngine | null }) => {
		return executeRun(data.input, data.gpuEngine);
	});
	let cachedState: CachedConeState | null = null;
	let cachedGpuEngine: ConeGpuEngine | null = null;
	let cachedIntersectionSignature: string | null = null;
	let cachedCombinedSignature: string | null = null;
	let rawConesCache: RawConesCache<ConeGpuRawConesOutput> | null = null;
	let rawConesCacheSignature: string | null = null;

	async function ensureStateAsync(
		preparedDataset: ConePreparedDataset,
		neighborLimit: number,
		sectorCount: number,
		gpuEngine: ConeGpuEngine,
		priorityYear: number,
	): Promise<CachedConeState> {
		const signature = buildDatasetSignature(preparedDataset, sectorCount, neighborLimit);
		if (cachedState && cachedState.signature === signature) {
			if (cachedState.annualPriorityYear !== priorityYear) {
				cachedState.annualDynamicTown.schedule(preparedDataset.scientificTimeline.years, priorityYear);
				cachedState.annualEdgeSamples.schedule(preparedDataset.scientificTimeline.years, priorityYear);
				cachedState.annualPriorityYear = priorityYear;
			}
			return cachedState;
		}
		disposeConeState(cachedState);
		const nextState = await buildConeState(preparedDataset, neighborLimit, sectorCount, gpuEngine, priorityYear);
		if (disposed) {
			disposeConeState(nextState);
			return nextState;
		}
		cachedState = nextState;
		return cachedState;
	}

	async function ensureGpuPreparation(
		gpuEngine: ConeGpuEngine,
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		stabilityLimit: number,
	): Promise<void> {
		if (cachedGpuEngine && cachedGpuEngine !== gpuEngine) {
			cachedGpuEngine.dispose();
			cachedGpuEngine = null;
			cachedIntersectionSignature = null;
			cachedCombinedSignature = null;
		}

		const intersectionSignature = [
			gpuEngine.profile,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
			stabilityLimit,
		].join('|');
		if (cachedGpuEngine !== gpuEngine || cachedIntersectionSignature !== intersectionSignature) {
			await gpuEngine.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, {
				stabilityLimit,
			});
			cachedIntersectionSignature = intersectionSignature;
		}

		const combinedSignature = [gpuEngine.profile, cityCount, azimuthSampleCount].join('|');
		if (cachedGpuEngine !== gpuEngine || cachedCombinedSignature !== combinedSignature) {
			await gpuEngine.prepareFinalCones(cityCount, azimuthSampleCount);
			cachedCombinedSignature = combinedSignature;
		}

		cachedGpuEngine = gpuEngine;
	}

	async function run(
		input: ConePipelineInput,
		gpuEngine?: ConeGpuEngine | null,
	): Promise<ConePipelineOutput> {
		return coordinator.request({ input, gpuEngine: gpuEngine ?? null });
	}

	async function executeRun(
		input: ConePipelineInput,
		gpuEngine: ConeGpuEngine | null,
	): Promise<ConePipelineOutput> {
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		const { preparedDataset, year, angularPrecisionDeg } = input;
		const neighborLimit = input.neighborLimit ?? 64;
		const sectorCount = input.sectorCount ?? 12;
		const stabilityLimit = input.stabilityLimit ?? 32;
		const attenuationRadians = input.attenuationRadians ?? 0.2617993878;
		if (!gpuEngine) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		const state = await ensureStateAsync(preparedDataset, neighborLimit, sectorCount, gpuEngine, year);
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		await gpuEngine.setStaticTownPrecompute(state.staticTown);
		const cities = preparedDataset.cities;
		if (cities.length === 0) return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		await Promise.all([
			state.annualDynamicTown.get(year),
			state.annualEdgeSamples.get(year),
		]);
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		const azimuthSampleCount = Math.max(3, Math.round(360 / angularPrecisionDeg));
		const cityCount = state.cityCount;
		const rawConesSignature = buildRawConesCacheSignature(
			preparedDataset,
			gpuEngine.profile,
			state.neighborLimit,
			azimuthSampleCount,
			attenuationRadians,
		);
		if (!rawConesCache || rawConesCacheSignature !== rawConesSignature) {
			rawConesCache?.dispose();
			rawConesCache = createRawConesCache<ConeGpuRawConesOutput>(async (cacheYear: number): Promise<ConeGpuRawConesOutput> => {
				const cachedDynamicTown = await state.annualDynamicTown.get(cacheYear);
				if (!cachedDynamicTown) {
					throw new Error(`Cone pipeline has no dynamic-town data for year ${cacheYear}.`);
				}
				await gpuEngine.prepareRawCones(cityCount, azimuthSampleCount);
				const cachedAnnualEdgeSamples = await state.annualEdgeSamples.get(cacheYear);
				const rawCones = await gpuEngine.dispatchRawCones(
					state.staticTown,
					cachedDynamicTown,
					MAX_CONE_LENGTH_METERS,
					cachedAnnualEdgeSamples.cones,
					attenuationRadians,
					{ mode: 'native' },
				);
				if (rawCones.kind !== 'native') {
					throw new Error('Cone pipeline expected native raw-cones output');
				}
				return rawCones;
			});
			rawConesCacheSignature = rawConesSignature;
			rawConesCache.schedule(preparedDataset.yearValues);
		}
		const rawConesWasCached = rawConesCache.has(year);
		if (!rawConesWasCached) {
			input.onRawConesPendingChange?.(true);
		}
		let rawCones: ConeGpuRawConesOutput;
		try {
			rawCones = await rawConesCache.get(year);
		} finally {
			if (!rawConesWasCached) {
				input.onRawConesPendingChange?.(false);
			}
		}
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		if (cityCount <= 0 || azimuthSampleCount <= 0) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		if (gpuEngine) {
			await ensureGpuPreparation(gpuEngine, cityCount, azimuthSampleCount, state.neighborLimit, stabilityLimit);
		}
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		const result = await computeConesGeometry(
			input,
			preparedDataset,
			state,
			azimuthSampleCount,
			gpuEngine,
			rawCones,
		);

		return result;
	}

	function dispose(): void {
		disposed = true;
		cachedGpuEngine?.dispose();
		cachedGpuEngine = null;
		cachedIntersectionSignature = null;
		cachedCombinedSignature = null;
		disposeConeState(cachedState);
		cachedState = null;
		rawConesCache?.dispose();
		rawConesCache = null;
		rawConesCacheSignature = null;
	}

	function invalidateIntersectionCache(): void {
		cachedIntersectionSignature = null;
		cachedCombinedSignature = null;
	}

	return { run, dispose, invalidateIntersectionCache };
}
