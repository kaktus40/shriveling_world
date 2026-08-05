import { ReplayCoordinator } from '$lib/compute/core/replay-coordinator';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import type { ConeGpuConeIntersectionsOutput, ConeGpuEngine, ConeGpuRawConesOutput } from '$lib/compute/backends/cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '$lib/compute/shared/final-cone-geometry';
import type { ConePipelineInput, ConePipelineOutput, ConePipeline } from './types';
import { AnnualCacheManager, type DatasetComputeContext } from '$lib/domain/pipeline';
import { PipelineEventBus } from '$lib/application/app/pipeline-event-bus';

// ── GPU geometry computation (T3: unified final-cones path) ───────────────

async function computeConesGeometry(
	input: ConePipelineInput,
	ctx: DatasetComputeContext,
	azimuthSampleCount: number,
	gpuEngine: ConeGpuEngine | null,
	rawCones: ConeGpuRawConesOutput,
): Promise<ConePipelineOutput> {
	if (!gpuEngine) {
		throw new Error('Cone pipeline requires a GPU engine');
	}
	const { coneLengthMeters, restrictionMode } = input;
	const stabilityLimit = input.stabilityLimit ?? 32;

	if (ctx.cityCount <= 0) {
		return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
	}
	const userScale = input.userScale;
	const cityMatrices = ctx.cityMatrices;
	const restrictionModeIndex = encodeFinalConeRestrictionMode(restrictionMode);
	const uniforms: CombinedRawFinalInputUniforms = {
		cityCount: ctx.cityCount,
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
		ctx.staticTown.overlapCandidates,
		ctx.staticTown.overlapCandidateCounts,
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
		ctx.tPays,
		coneIntersections,
		cityMatrices,
		uniforms,
		{ mode: 'native' },
	);
}

// ── Pipeline factory ───────────────────────────────────────────────────────

export function createConePipeline(eventBus?: PipelineEventBus): ConePipeline {
	let disposed = false;
	const coordinator = new ReplayCoordinator(async (data: { input: ConePipelineInput, gpuEngine: ConeGpuEngine | null, ctx: DatasetComputeContext }) => {
		return executeRun(data.input, data.gpuEngine, data.ctx);
	});
	let cachedGpuEngine: ConeGpuEngine | null = null;
	let cachedIntersectionSignature: string | null = null;
	let cachedCombinedSignature: string | null = null;
	const cacheManager = new AnnualCacheManager();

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
		ctx?: DatasetComputeContext,
	): Promise<ConePipelineOutput> {
		if (!ctx) {
			throw new Error('Cone pipeline requires a DatasetComputeContext');
		}
		return coordinator.request({ input, gpuEngine: gpuEngine ?? null, ctx });
	}

	async function executeRun(
		input: ConePipelineInput,
		gpuEngine: ConeGpuEngine | null,
		ctx: DatasetComputeContext,
	): Promise<ConePipelineOutput> {
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		const { preparedDataset, year, angularPrecisionDeg } = input;
		const neighborLimit = input.neighborLimit ?? 64;
		const stabilityLimit = input.stabilityLimit ?? 32;
		const attenuationRadians = input.attenuationRadians ?? 0.2617993878;
		if (!gpuEngine) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		await gpuEngine.setStaticTownPrecompute(ctx.staticTown);
		const cities = preparedDataset.cities;
		if (cities.length === 0) return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };

		const dynamicTown = cacheManager.setupDynamicTownCache(preparedDataset, ctx.staticTown, year);
		const edgeSamples = cacheManager.setupEdgeSamplesCache(preparedDataset, ctx.staticTown, year);

		await Promise.all([
			dynamicTown.get(year),
			edgeSamples.get(year),
		]);
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		const azimuthSampleCount = Math.max(3, Math.round(360 / angularPrecisionDeg));
		const cityCount = ctx.cityCount;

		const rawConesCache = cacheManager.setupRawConesCache(
			preparedDataset,
			gpuEngine,
			ctx.staticTown,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
			attenuationRadians,
			dynamicTown,
			edgeSamples,
		);

		const rawConesWasCached = rawConesCache.has(year);
		if (!rawConesWasCached) {
			input.onRawConesPendingChange?.(true);
			eventBus?.emit({ type: 'raw-cones-pending', pending: true });
		}
		let rawCones: ConeGpuRawConesOutput;
		try {
			rawCones = await rawConesCache.get(year);
		} finally {
			if (!rawConesWasCached) {
				input.onRawConesPendingChange?.(false);
				eventBus?.emit({ type: 'raw-cones-pending', pending: false });
			}
		}
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		if (cityCount <= 0 || azimuthSampleCount <= 0) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		if (gpuEngine) {
			await ensureGpuPreparation(gpuEngine, cityCount, azimuthSampleCount, neighborLimit, stabilityLimit);
		}
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		const result = await computeConesGeometry(
			input,
			ctx,
			azimuthSampleCount,
			gpuEngine,
			rawCones,
		);

		eventBus?.emit({ type: 'replay-settled' });
		return result;
	}

	function dispose(): void {
		disposed = true;
		cachedGpuEngine?.dispose();
		cachedGpuEngine = null;
		cachedIntersectionSignature = null;
		cachedCombinedSignature = null;
		cacheManager.dispose();
	}

	function invalidateIntersectionCache(): void {
		cachedIntersectionSignature = null;
		cachedCombinedSignature = null;
	}

	return { run, dispose, invalidateIntersectionCache };
}
