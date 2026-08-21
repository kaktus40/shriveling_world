import { ReplayCoordinator } from '$lib/compute/core/replay-coordinator';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import type { ConeGpuEngine, ConeGpuFusedConesOutput } from '$lib/compute/backends/cone-compute-backend';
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
	fusedCones: ConeGpuFusedConesOutput,
): Promise<ConePipelineOutput> {
	if (!gpuEngine) {
		throw new Error('Cone pipeline requires a GPU engine');
	}
	const { coneLengthMeters, restrictionMode } = input;

	if (ctx.cityCount <= 0) {
		return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
	}
	const userScale = input.userScale;
	const cityMatrices = ctx.staticTown.cityNed2EcefMatrices;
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

	return gpuEngine.dispatchFinalCones(
		fusedCones,
		ctx.tPays,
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
	let cachedFusedSignature: string | null = null;
	let cachedCombinedSignature: string | null = null;
	const cacheManager = new AnnualCacheManager();

	async function ensureGpuPreparation(
		gpuEngine: ConeGpuEngine,
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
	): Promise<void> {
		if (cachedGpuEngine && cachedGpuEngine !== gpuEngine) {
			cachedGpuEngine.dispose();
			cachedGpuEngine = null;
			cachedFusedSignature = null;
			cachedCombinedSignature = null;
		}

		const fusedSignature = [
			gpuEngine.profile,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
		].join('|');
		if (cachedGpuEngine !== gpuEngine || cachedFusedSignature !== fusedSignature) {
			await gpuEngine.prepareFusedCones(cityCount, azimuthSampleCount, neighborLimit);
			cachedFusedSignature = fusedSignature;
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
		return coordinator.request({ input, gpuEngine: gpuEngine ?? null, ctx });
	}

	async function executeRun(
		input: ConePipelineInput,
		gpuEngine: ConeGpuEngine | null,
		ctx: DatasetComputeContext | undefined,
	): Promise<ConePipelineOutput> {
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		if (!ctx) {
			throw new Error('Cone pipeline requires a DatasetComputeContext');
		}
		const { preparedDataset, year, angularPrecisionDeg } = input;
		const neighborLimit = input.neighborLimit ?? 64;
		const attenuationRadians = input.attenuationRadians ?? 0.2617993878;
		if (!gpuEngine) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}

		await gpuEngine.setStaticTownPrecompute(ctx.staticTown);
		const cities = preparedDataset.cities;
		if (cities.length === 0) return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };

		const dynamicTown = cacheManager.setupDynamicTownCache(preparedDataset, ctx.staticTown, year);
		const edgeSamples = cacheManager.setupAnnualSamplesCache(preparedDataset, ctx.staticTown, year, ctx);

		await Promise.all([
			dynamicTown.get(year),
			edgeSamples.get(year),
		]);
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		const azimuthSampleCount = Math.max(3, Math.round(360 / angularPrecisionDeg));
		const cityCount = ctx.cityCount;

		const fusedConesCache = cacheManager.setupFusedConesCache(
			preparedDataset,
			gpuEngine,
			ctx.staticTown,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
			attenuationRadians,
			dynamicTown,
			edgeSamples,
			ctx.gpuResidentAlphaChain,
			20,
		);
		
		cacheManager.recenterFusedConesCache(year);

		const fusedConesWasCached = fusedConesCache.has(year);
		if (!fusedConesWasCached) {
			eventBus?.emit({ type: 'raw-cones-pending', pending: true });
		}
		let fusedCones: ConeGpuFusedConesOutput;
		try {
			fusedCones = await fusedConesCache.get(year);
		} finally {
			if (!fusedConesWasCached) {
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
			await ensureGpuPreparation(gpuEngine, cityCount, azimuthSampleCount, neighborLimit);
		}
		if (disposed) {
			return { kind: 'float32', finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
		}
		const result = await computeConesGeometry(
			input,
			ctx,
			azimuthSampleCount,
			gpuEngine,
			fusedCones,
		);

		eventBus?.emit({ type: 'replay-settled' });
		return result;
	}

	function dispose(): void {
		disposed = true;
		cachedGpuEngine?.dispose();
		cachedGpuEngine = null;
		cachedFusedSignature = null;
		cachedCombinedSignature = null;
		cacheManager.dispose();
	}

	function invalidateIntersectionCache(): void {
		cachedFusedSignature = null;
		cachedCombinedSignature = null;
	}

	return { run, dispose, invalidateIntersectionCache };
}
