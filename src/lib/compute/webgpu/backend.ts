import { WarmingOrchestrator } from "./warming";
import {
	createCpuComputeBackend,
	type CpuComputeBackend,
} from '../cpu';
import { getGpuBufferUsage, remapBenchmarkProfile, tagDiagnostics } from '../shared/compute';
import { createWebGpuComputeResources } from './resources';
import { runWebGpuCurveGeometryPass } from './passes/curve-geometry';
import { runWebGpuFinalConesPass } from './passes/final-cones';
import type {
	ComputeCapabilities,
	ComputeProfileSelection,
	ComputeBackend,
	ComputeBackendDescriptor,
	ComputeInput,
	ComputeOptions,
	ComputeResult,
	ComputeProgressEvent,
	ComputeStage,
	StageTiming,
} from '../core';
import type { DatasetDiagnostic } from '../../domain/data';
import type { WebGpuComputeContext, WebGpuComputeResources } from './types';
import type { GpuBufferAllocation } from './buffers';
import type { ComputeGpuBufferContract } from '../gpu';
import { createAndWriteWebGpuBuffer } from '../gpu';
import { runWebGpuBoundaryStages } from './boundary';
import { runWebGpuConeStages } from './cone';

/** Options used to build the WebGPU backend. */
export interface WebGpuComputeBackendOptions {
	/** Optional pre-existing GPU device used by the backend. */
	readonly device?: GPUDevice | null;
	/** Optional adapter factory used when no device is injected. */
	readonly requestAdapter?: () => Promise<GPUAdapter | null>;
	/** Optional CPU backend used as a temporary orchestration delegate. */
	readonly cpuBackend?: CpuComputeBackend;
}

/** Lightweight WebGPU backend for the migration. */
export class WebGpuComputeBackend implements ComputeBackend {
	readonly profile = 'webgpu' as const;
	readonly #cpuBackend: CpuComputeBackend;
	#warmingOrchestrator: WarmingOrchestrator | null = null;
	#device: GPUDevice | null;
	#requestAdapter: (() => Promise<GPUAdapter | null>) | null;
	#resources: WebGpuComputeResources | null = null;

	constructor(options: WebGpuComputeBackendOptions = {}) {
		this.#device = options.device ?? null;
		this.#requestAdapter = options.requestAdapter ?? null;
		this.#cpuBackend = options.cpuBackend ?? createCpuComputeBackend();
	}

	async warm(): Promise<void> {
		if (!(await this.ensureAvailable())) {
			throw new Error('WebGPU compute backend unavailable: no adapter could be created');
		}
		await this.ensureContext();
		await this.ensureResources();
	}

	private async ensureWarmingOrchestrator(result: ComputeResult): Promise<WarmingOrchestrator> {
		if (this.#warmingOrchestrator) {
			return this.#warmingOrchestrator;
		}
		
		const span = result.preparedDataset.speedTimeline.span;
		const allYears = [];
		for(let year = span.beginYear; year <= span.endYear; year++) {
			allYears.push(year);
		}

		this.#warmingOrchestrator = new WarmingOrchestrator(
			await this.ensureContext(),
			await this.ensureResources(),
			result,
			allYears
		);
		return this.#warmingOrchestrator;
	}

	async computeFrame(
		input: ComputeInput,
		options: ComputeOptions = {},
		selection?: ComputeProfileSelection,
	): Promise<ComputeResult> {
		const context = await this.ensureContext();
		const emitProgress = (event: ComputeProgressEvent): void => {
			options.onProgress?.(event);
		};
		const delegatedSelection: ComputeProfileSelection =
			selection ?? {
				selected: 'webgpu',
				fallbackUsed: false,
				capabilities: webgpuCapabilities(true),
			};
		emitProgress({
			stage: 'csv-ingestion',
			scope: 'ingestion',
			profile: this.profile,
			status: 'started',
			detail: 'Delegating dataset ingestion to the CPU reference backend.',
		});
		const result = await this.#cpuBackend.computeFrame(input, options, delegatedSelection);
		emitProgress({
			stage: 'prepared-dataset',
			scope: 'precompute',
			profile: this.profile,
			status: 'completed',
			detail: 'CPU reference data is ready for WebGPU passes.',
		});
		
		if ((options as any)._invalidateStatic) {
			this.#resources?.staticInvariants?.clear();
			this.#warmingOrchestrator = null;
		}

		// Initialize warming orchestrator
		const warming = await this.ensureWarmingOrchestrator(result);
		const dynamicYear = options.dynamicYear ?? result.preparedDataset.speedTimeline.span.beginYear;
		warming.setFocusYear(dynamicYear);

		const cachedAnnualRim = warming.getCache().get(dynamicYear);
		const cachedCiseledRim = cachedAnnualRim
			? createGpuBufferAllocationFromFloat32Array(
					context.device,
					cachedAnnualRim,
					'webgpu-annual-ciseled-cone-rim',
					'ciseled annual rim cache',
				)
			: undefined;

		const resources = await this.ensureResources();
		const coneStages = await runWebGpuConeStages(context, result, resources, options, cachedCiseledRim);
		const extraTimings: StageTiming[] = [...coneStages.extraTimings];
		const compareDiagnostics: DatasetDiagnostic[] = [...coneStages.diagnostics];
		const finalConeSource = coneStages.ciseledConeRimEcef ?? cachedCiseledRim ?? null;
		const rawConeSource = result.rawCones
			? createGpuBufferAllocationFromFloat32Array(
					context.device,
					result.rawCones.rawConeRimEcef,
					'webgpu-raw-cone-rim',
					'raw cone rim cache',
				)
			: null;

		if (options.curve?.enabled === true && result.staticTown && result.curveGeometry) {
			emitProgress({
				stage: 'final-curves-precompute',
				scope: 'precompute',
				profile: this.profile,
				status: 'started',
				detail: 'Dispatching WebGPU curve geometry pass.',
			});
			const curvePass = await runWebGpuCurveGeometryPass({
				context,
				result,
				options,
				resources,
				usage: getGpuBufferUsage(),
				onProgress: (detail) =>
					emitProgress({
						stage: 'final-curves-precompute',
						scope: 'precompute',
						profile: this.profile,
						status: 'started',
						detail,
					}),
			});
			extraTimings.push(curvePass.timing);
			compareDiagnostics.push(...curvePass.diagnostics);
			emitProgress({
				stage: 'final-curves-precompute',
				scope: 'precompute',
				profile: this.profile,
				status: 'completed',
				detail: 'WebGPU curve geometry pass completed.',
			});
		}

		for (const geojsonRun of result.geojsonRuns) {
			// Boundary/Clipping pass
			emitProgress({
				stage: 'geojson-boundary-raycast',
				scope: 'precompute',
				profile: this.profile,
				status: 'started',
				detail: 'Dispatching WebGPU boundary and final geometry passes.',
			});
			const boundaryPass = await runWebGpuBoundaryStages(
				context,
				result,
				geojsonRun,
				resources,
				options.projection,
				options,
			);
			extraTimings.push(boundaryPass.timing);
			if (boundaryPass.townBoundaryAngular && boundaryPass.townBoundaryEcef && finalConeSource && shouldRunStage(options, 'final-cones-precompute') && geojsonRun.finalCones) {
				const finalConesPass = await runWebGpuFinalConesPass({
					context,
					result,
					resources,
					rawConeRim: rawConeSource ?? (finalConeSource as GpuBufferAllocation),
					ciseledConeRim: finalConeSource,
					townBoundaryAngular: boundaryPass.townBoundaryAngular,
					townBoundaryEcef: boundaryPass.townBoundaryEcef,
					options,
					onProgress: (detail) =>
						emitProgress({
							stage: 'final-cones-precompute',
							scope: 'precompute',
							profile: this.profile,
							status: 'started',
							detail,
						}),
				});
				extraTimings.push(finalConesPass.timing);
				compareDiagnostics.push(...finalConesPass.diagnostics);
			}

			if (boundaryPass.extraTimings) {
				extraTimings.push(...boundaryPass.extraTimings);
			}
			compareDiagnostics.push(...boundaryPass.diagnostics);
			emitProgress({
				stage: 'final-cones-precompute',
				scope: 'precompute',
				profile: this.profile,
				status: 'completed',
				detail: 'WebGPU final cone and country passes completed.',
			});
		}

		return {
			...result,
			selection: delegatedSelection,
			benchmark: remapBenchmarkProfile(
				result.benchmark,
				this.profile,
				extraTimings,
			['WebGPU backend dispatches city NED-to-ECEF, raw-cone alpha, cone-cone, boundary, final cone geometry, final country geometry and final curve geometry passes.'],
			),
			diagnostics: [
				...result.diagnostics,
				...tagDiagnostics(compareDiagnostics, this.profile),
			],
		};
	}

	async dispose(): Promise<void> {
		await this.#cpuBackend.dispose();
		this.#resources = null;
		this.#device = null;
		this.#warmingOrchestrator = null;
	}

	async ensureAvailable(): Promise<boolean> {
		return probeWebGpuAvailability(this.#device, this.#requestAdapter);
	}

	async ensureContext(): Promise<WebGpuComputeContext> {
		const device = await this.ensureDevice();
		return {
			device,
			queue: device.queue,
			selection: {
				selected: 'webgpu',
				fallbackUsed: false,
				capabilities: webgpuCapabilities(true),
			},
		};
	}

	async ensureResources(): Promise<WebGpuComputeResources> {
		if (this.#resources) {
			return this.#resources;
		}
		const device = await this.ensureDevice();
		this.#resources = createWebGpuComputeResources(device);
		return this.#resources;
	}

	private async ensureDevice(): Promise<GPUDevice> {
		if (this.#device) {
			return this.#device;
		}
		const requestAdapter = this.#requestAdapter ?? defaultRequestWebGpuAdapter;
		const adapter = await requestAdapter();
		if (!adapter) {
			throw new Error('WebGPU compute backend unavailable: no adapter could be created');
		}
		this.#device = await adapter.requestDevice();
		return this.#device;
	}
}

/** Returns the WebGPU capability snapshot. */
export function webgpuCapabilities(available = false): ComputeCapabilities {
	return {
		webgpuAvailable: available,
		webgl2Available: false,
		cpuAvailable: true,
		notes: available ? ['WebGPU backend available'] : ['WebGPU unavailable'],
	};
}

/** Probes whether a WebGPU device can be created. */
export async function probeWebGpuAvailability(
	device?: GPUDevice | null,
	requestAdapter?: (() => Promise<GPUAdapter | null>) | null,
): Promise<boolean> {
	if (device) {
		return true;
	}
	const adapter = await (requestAdapter ?? defaultRequestWebGpuAdapter)();
	return adapter !== null;
}

/** Creates the default WebGPU backend descriptor. */
export function createWebGpuComputeBackendDescriptor(
	options: WebGpuComputeBackendOptions = {},
): ComputeBackendDescriptor {
	return {
		profile: 'webgpu',
		isAvailable: () => probeWebGpuAvailability(options.device ?? null, options.requestAdapter ?? null),
		create: async () =>
			new WebGpuComputeBackend({
				...options,
				requestAdapter: options.requestAdapter ?? defaultRequestWebGpuAdapter,
			}),
	};
}

/** Requests a WebGPU adapter from the browser runtime. */
export async function defaultRequestWebGpuAdapter(): Promise<GPUAdapter | null> {
	if (typeof navigator === 'undefined') {
		return null;
	}
	const navigatorGpu = (navigator as Navigator & { gpu?: GPU }).gpu;
	if (!navigatorGpu) {
		return null;
	}
	return navigatorGpu.requestAdapter();
}

function shouldRunStage(options: ComputeOptions, stage: ComputeStage): boolean {
	return !options.passFilter || options.passFilter.includes(stage);
}

function createGpuBufferAllocationFromFloat32Array(
	device: GPUDevice,
	data: Float32Array,
	name: string,
	note: string,
): GpuBufferAllocation {
	const usage = getGpuBufferUsage();
	const buffer = createAndWriteWebGpuBuffer(device, Math.max(data.byteLength, Float32Array.BYTES_PER_ELEMENT), usage.STORAGE | usage.COPY_DST, data);
	const contract: ComputeGpuBufferContract = {
		name,
		elementType: 'float32',
		strideBytes: 4 * Float32Array.BYTES_PER_ELEMENT,
		count: data.length / 4,
		linearUnit: 'meters',
		coordinateOrder: 'ecef',
		notes: [note],
	};
	return { buffer, contract };
}
