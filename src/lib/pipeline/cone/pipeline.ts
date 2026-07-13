import type { PreparedDataset } from '$lib/domain/data';
import {
	computeStaticTownPrecomputeCpu,
	computeDynamicTownPrecompute,
	computeRawConePrecomputeCpu,
	CITY_PAIR_INVARIANT_STRIDE,
	type StaticTownPrecompute,
	type DynamicTownPrecompute,
	type RawConePrecompute,
	type ConeIntersectionOraclePrecompute,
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
import type { ConePipelineInput, ConePipelineOutput, ConePipeline } from './types';

const HALF_EARTH_CIRCUMFERENCE_METERS = Math.PI * EARTH_RADIUS_METERS;

function computeStaticTown(preparedDataset: PreparedDataset, neighborLimit: number): StaticTownPrecompute {
	return computeStaticTownPrecomputeCpu(preparedDataset, {
		sectorCount: 4,
		neighborLimit,
	});
}

// ── GPU geometry computation (T3: unified combined-raw-final path) ─────────

async function computeConesGeometryGpu(
	input: ConePipelineInput,
	staticTown: StaticTownPrecompute,
	dynamicTown: DynamicTownPrecompute,
	azimuthSampleCount: number,
	cityCount: number,
	gpuEngine: ConeGpuEngine,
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

	await gpuEngine.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, {
		algorithmMode: 1,
	});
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
	async function run(
		input: ConePipelineInput,
		gpuEngine?: ConeGpuEngine | null,
	): Promise<ConePipelineOutput> {
		const { preparedDataset, year, angularPrecisionDeg, shape, coneLengthMeters } = input;
		const neighborLimit = input.neighborLimit ?? 64;

		const cities = preparedDataset.cities;
		if (cities.length === 0) return { finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };

		const staticTown = computeStaticTown(preparedDataset, neighborLimit);
		const annualDynamicTown = computeDynamicTownPrecompute(
			preparedDataset,
			staticTown,
			preparedDataset.scientificTimeline,
		);
		const dynamicTown = annualDynamicTown.get(year);
		if (!dynamicTown) {
			throw new Error(`Cone pipeline has no dynamic-town data for year ${year}.`);
		}
		const azimuthSampleCount = Math.max(3, Math.round(360 / angularPrecisionDeg));
		const cityCount = Math.min(cities.length, staticTown.cityNed2EcefMatrices.length / 16);

		if (cityCount <= 0 || azimuthSampleCount <= 0) {
			return { finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		if (!gpuEngine) {
			throw new Error('Cone pipeline requires a GPU engine');
		}

		const result = await computeConesGeometryGpu(input, staticTown, dynamicTown, azimuthSampleCount, cityCount, gpuEngine);

		return { finalConeGeometry: result.finalConeGeometry, finalConeUvs: result.finalConeUvs };
	}

	function dispose(): void {
	}

	function invalidateIntersectionCache(): void {
	}

	return { run, dispose, invalidateIntersectionCache };
}
