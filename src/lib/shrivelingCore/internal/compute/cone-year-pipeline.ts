/**
 * shrivelingCore — annual cone compute pipeline (one dataset year).
 *
 * Owns the canonical GPU dispatch sequence for a single year:
 *   prepare → curves → fused cones (+ readback) → final cones
 * Every stage is timed and forwarded to the optional `onStep` debug callback.
 * Benchmarks and the application shell both drive the pipeline through this
 * module so their chronos share the same semantics.
 */

import type { ConeGpuEngine, ConeGpuFusedConesOutput, ConeGpuOutput } from '$lib/compute/backends/cone-compute-backend';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import {
	buildAnnualConeSamplesFromPhase,
	buildAnnualCurveSamplesForPreparedDataset,
	computeDynamicTownPrecompute,
	type EdgeAlphaAtlas,
	type EdgeAlphaPhaseOutput,
} from '$lib/domain/topology';
import type { GpuResidentAlphaChain } from '$lib/compute/backends/edge-alpha-phase-runtime';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/topology';
import type { PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import type { FinalConeRestrictionMode } from '$lib/domain/topology';
import {
	packCityMatricesColumns,
	type CombinedRawFinalInputUniforms,
} from '$lib/compute/shared/final-cone-geometry';
import { APP_DEFAULT_PROJECTION_SETTINGS } from '$lib/application/app/projection';
import { APP_GLOBE_RADIUS } from '$lib/application/app/geometry';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';

export interface ConeYearPipelineOptions {
	/** Debug chronometry: called once per stage with its wall duration. */
	readonly onStep?: (stepName: string, durationMs: number, meta?: Record<string, unknown>) => void;
	/** Optional GPU timestamp wrapper (webgl2 disjoint timers). WebGPU reports its own timings. */
	readonly measureGpuTime?: <T>(fn: () => Promise<T>) => Promise<{ result: T; gpuMs: number }>;
	/** Optional liveness guard (throws when the WebGL2 context is lost mid-run). */
	readonly assertAlive?: () => void;
}

export interface ConeYearPipelineInput {
	readonly engine: ConeGpuEngine;
	readonly staticTown: StaticTownPrecompute;
	readonly preparedDataset: PreparedDatasetWithTimeline;
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly neighborLimit: number;
	readonly attenuationRadians: number;
	readonly year: number;
	readonly coneLengthMeters: number;
	readonly restrictionMode: FinalConeRestrictionMode | string;
	/** CPU-side edge alpha atlas/phase (used when no GPU-resident chain is available). */
	readonly edgeAlpha?: { atlas: EdgeAlphaAtlas; phase: EdgeAlphaPhaseOutput } | null;
	/** GPU-resident alpha chain (webgpu path) — replaces CPU-built annual cone samples. */
	readonly gpuResidentChain?: GpuResidentAlphaChain | null;
	/** When false, skip the fused-cones CPU readback entirely. Defaults to true for parity. */
	readonly readbackFusedCones?: boolean;
	/** When true, read back the raw rim ECEF from pass A (before intersections) for parity. */
	readonly readbackRawRim?: boolean;
}

export interface ConeYearStageTimings {
	pipelinePrepareMs: number;
	curvesMs: number;
	fusedConesMs: number;
	finalConesMs: number;
}

export interface ConeYearGpuTimings {
	fusedConesGpuMs: number;
	finalConesGpuMs: number;
}

export interface ConeYearResult {
	readonly timings: ConeYearStageTimings;
	readonly gpuTimings: ConeYearGpuTimings;
	/** Readback vec4 per ray: xyz = raw rim ECEF, w = fused distance. */
	readonly fusedConesData: Float32Array | undefined;
	/** Readback vec4 per ray from pass A: xyz = raw rim ECEF, w = 1. Only set when readbackRawRim=true. */
	readonly rawRimData: Float32Array | undefined;
	readonly finalOutput: ConeGpuOutput;
	readonly dynamicTown: DynamicTownPrecompute;
	readonly yearIndex: number;
}

function step<T>(
	onStep: ConeYearPipelineOptions['onStep'],
	name: string,
	fn: () => T | Promise<T>,
	meta?: () => Record<string, unknown> | undefined,
): Promise<T> {
	const startedAt = performance.now();
	return Promise.resolve()
		.then(fn)
		.then((result) => {
			onStep?.(name, performance.now() - startedAt, meta?.());
			return result;
		})
		.catch((error) => {
			onStep?.(`${name}:error`, performance.now() - startedAt, { error: String(error) });
			throw error;
		});
}

export async function computeConeYear(
	options: ConeYearPipelineOptions,
	input: ConeYearPipelineInput,
): Promise<ConeYearResult> {
	const { engine, staticTown, preparedDataset } = input;
	const onStep = options.onStep;
	const measureGpuTime = options.measureGpuTime ?? (async <T,>(fn: () => Promise<T>) => ({ result: await fn(), gpuMs: -1 }));
	const assertAlive = options.assertAlive ?? (() => {});

	const timeline = preparedDataset.scientificTimeline;
	if (!timeline) throw new Error('computeConeYear requires a scientific timeline');
	const cityMatrices = packCityMatricesColumns(staticTown, input.cityCount);	const encodedRestrictionMode = encodeFinalConeRestrictionMode(input.restrictionMode as FinalConeRestrictionMode);

	const timings: ConeYearStageTimings = { pipelinePrepareMs: 0, curvesMs: 0, fusedConesMs: 0, finalConesMs: 0 };
	const gpuTimings: ConeYearGpuTimings = { fusedConesGpuMs: -1, finalConesGpuMs: -1 };

	// ── Prepare ──────────────────────────────────────────────────────────
	const prepareStartedAt = performance.now();
	const { dynamicTown } = await step(onStep, 'prepare', async () => {
		await engine.prepareFusedCones(input.cityCount, input.azimuthSampleCount, input.neighborLimit, { includeDebugMetadata: true });
		await engine.prepareFinalCones(input.cityCount, input.azimuthSampleCount);
		const dynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline, input.year).get(input.year);
		if (!dynamicTown) throw new Error(`Missing dynamic town for year ${input.year}`);
		return { dynamicTown };
	}, () => ({ cities: input.cityCount }));
	timings.pipelinePrepareMs = Math.round(performance.now() - prepareStartedAt);
	assertAlive();

	// ── Curves ───────────────────────────────────────────────────────────
	const curvesStartedAt = performance.now();
	await step(onStep, 'curves', () => {
		buildAnnualCurveSamplesForPreparedDataset(preparedDataset, staticTown, input.year);
	});
	timings.curvesMs = Math.round(performance.now() - curvesStartedAt);

	// ── Fused cones ─────────────────────────────────────────────────────
	const yearIndex = preparedDataset.yearValues.indexOf(input.year);
	const annualCones = input.gpuResidentChain || !input.edgeAlpha
		? undefined
		: buildAnnualConeSamplesFromPhase(input.edgeAlpha.atlas, input.edgeAlpha.phase, yearIndex, input.cityCount);

	const dispatchFused = (): Promise<ConeGpuFusedConesOutput> => engine.dispatchFusedCones(
		staticTown,
		dynamicTown,
		input.coneLengthMeters,
		annualCones,
		input.attenuationRadians,
		{
			mode: 'native',
			...(input.gpuResidentChain ? { gpuResidentAlphaChain: input.gpuResidentChain, yearIndex } : {}),
		},
	);

	const fusedStartedAt = performance.now();
	const fusedOutput = await step(onStep, 'fusedCones', dispatchFused, () => ({ rays: input.cityCount * input.azimuthSampleCount }));
	timings.fusedConesMs = Math.round(performance.now() - fusedStartedAt);
	assertAlive();

	if ('gpuTimingsMs' in fusedOutput && typeof fusedOutput.gpuTimingsMs === 'number') {
		gpuTimings.fusedConesGpuMs = Math.round(fusedOutput.gpuTimingsMs);
	} else {
		gpuTimings.fusedConesGpuMs = Math.round((await measureGpuTime(async () => {
			return await dispatchFused();
		})).gpuMs);
	}

	const fusedConesData = fusedOutput.kind === 'native' && input.readbackFusedCones !== false
		? await step(onStep, 'fusedReadback', () =>
			engine.readbackFusedCones(fusedOutput.fusedCones as Parameters<ConeGpuEngine['readbackFusedCones']>[0], input.cityCount, input.azimuthSampleCount))
		: fusedOutput.kind === 'readback'
			? fusedOutput.fusedCones
			: undefined;

	// ── Raw rim readback (pass A intermediate, for step-by-step parity) ──
	let rawRimData: Float32Array | undefined;
	if (input.readbackRawRim && fusedOutput.kind === 'native') {
		rawRimData = await step(onStep, 'rawRimReadback', () =>
			engine.readbackRawRim(input.cityCount, input.azimuthSampleCount));
	}

	// ── Final cones ──
	const tPaysFill = new Float32Array(input.cityCount * input.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS);
	const finalUniforms: CombinedRawFinalInputUniforms = {
		cityCount: input.cityCount,
		azimuthSampleCount: input.azimuthSampleCount,
		restrictionMode: encodedRestrictionMode,
		coneLengthMeters: input.coneLengthMeters,
		userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
		projectionStart: 'none',
		projectionEnd: 'none',
		projectionPercent: 0,
		projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
		projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
	};
	const fusedInput = fusedOutput.kind === 'native' ? fusedOutput : (fusedConesData ? new Float32Array(fusedConesData) : undefined);

	const dispatchFinal = (): Promise<ConeGpuOutput> => engine.dispatchFinalCones(fusedInput, tPaysFill, cityMatrices, finalUniforms, { mode: 'native' });

	const finalStartedAt = performance.now();
	const finalOutput = await step(onStep, 'finalCones', dispatchFinal, () => ({ cities: input.cityCount }));
	timings.finalConesMs = Math.round(performance.now() - finalStartedAt);
	assertAlive();

	if ('gpuTimingsMs' in finalOutput && typeof finalOutput.gpuTimingsMs === 'number') {
		gpuTimings.finalConesGpuMs = Math.round(finalOutput.gpuTimingsMs);
	} else {
		gpuTimings.finalConesGpuMs = Math.round((await measureGpuTime(() => dispatchFinal())).gpuMs);
	}

	return { timings, gpuTimings, fusedConesData, rawRimData, finalOutput, dynamicTown, yearIndex };
}
