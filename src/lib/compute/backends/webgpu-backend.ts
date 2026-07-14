import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';
import type { BindableBuffer } from './types';
import type {
	CountryComputeKernel,
	FinalCountriesDispatchInput,
	FinalCountriesDispatchResult,
	PreparedCountryContext,
} from './compute-backend';
import {
	buildCountryUniformBlock,
	buildCountryVertexPayload,
	flattenCountryIndices,
	flattenCountryUvs,
} from '$lib/compute/shared/final-country-geometry';
import finalCountriesShaderSource from '$lib/compute/kernels/final-countries/webgpu.wgsl?raw';
import sharedProjectionWebGpuShaderSource from '$lib/compute/kernels/shared/projection/webgpu.wgsl?raw';

// Register WebGPU compute shader extensions (side-effect barrel import)
import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

// ── Public types ──────────────────────────────────────────────────────────

/** Description of a persistent WebGPU compute kernel. */
export interface WebGpuKernelDescriptor {
	readonly name: string;
	readonly wgsl: string;
	readonly bindingsMapping: ComputeBindingMapping;
	readonly entryPoint?: string;
}

// ── Internal context ──────────────────────────────────────────────────────

interface WebGpuCountryResources {
	readonly computeShader: ComputeShader;
	readonly inputStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly outputStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
}

export interface WebGpuCountryContext extends PreparedCountryContext {
	readonly resources: WebGpuCountryResources;
}

// ── Backend ───────────────────────────────────────────────────────────────

/**
 * WebGPU compute backend. Hosts `ComputeShader` kernels on the renderer's own
 * `WebGPUEngine` (shared device) and produces `StorageBuffer`s that Babylon can
 * bind directly as vertex buffers, removing the compute→render readback.
 */
export class WebGpuComputeBackend implements CountryComputeKernel {
	readonly profile = 'webgpu' as const;

	/** Cache of compiled compute pipelines keyed by WGSL source. */
	private readonly pipelineCache = new Map<string, ComputeShader>();

	constructor(private readonly engine: WebGPUEngine) {}

	disposeResources(): void {
		for (const shader of this.pipelineCache.values()) {
			(shader as { dispose?: () => void }).dispose?.();
		}
		this.pipelineCache.clear();
	}

	getEngine(): WebGPUEngine {
		return this.engine;
	}

	// ── Raw buffer / shader factory (reusable by future kernels) ───────────

	createVertexStorageBuffer(byteLength: number, label?: string): StorageBuffer {
		return new StorageBuffer(
			this.engine,
			byteLength,
			Constants.BUFFER_CREATIONFLAG_VERTEX |
				Constants.BUFFER_CREATIONFLAG_READ |
				Constants.BUFFER_CREATIONFLAG_WRITE,
			label,
		);
	}

	createComputeShader(descriptor: WebGpuKernelDescriptor): ComputeShader {
		const cached = this.pipelineCache.get(descriptor.wgsl);
		if (cached) return cached;
		const cs = new ComputeShader(
			descriptor.name,
			this.engine,
			{ computeSource: descriptor.wgsl },
			{
				bindingsMapping: descriptor.bindingsMapping,
				entryPoint: descriptor.entryPoint ?? 'main',
			},
		);
		this.pipelineCache.set(descriptor.wgsl, cs);
		return cs;
	}

	// ── CountryComputeKernel implementation ────────────────────────────────

	prepare(geometries: readonly import('$lib/domain/geojson').CountryRenderPreGeometry[]): WebGpuCountryContext | null {
		const vertexPayload = buildCountryVertexPayload(geometries);
		if (vertexPayload.length === 0) {
			return null;
		}

		const vertexCount = vertexPayload.length / 4;
		const inputStorage = new StorageBuffer(
			this.engine,
			vertexPayload.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'final-countries-input',
		);
		inputStorage.update(vertexPayload);

		const uniformStorage = new StorageBuffer(
			this.engine,
			24 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'final-countries-uniforms',
		);

		const outputStorage = this.createVertexStorageBuffer(
			vertexCount * 3 * Float32Array.BYTES_PER_ELEMENT,
			'final-countries-output',
		);

		const computeShader = this.createComputeShader({
			name: 'final-countries',
			wgsl: [sharedProjectionWebGpuShaderSource, finalCountriesShaderSource].join('\n'),
			bindingsMapping: {
				input_vertices: { group: 0, binding: 0 },
				uniforms: { group: 0, binding: 1 },
				output_vertices: { group: 0, binding: 2 },
			},
		});

		const shaderReadyPromise =
			computeShader.isReady()
				? Promise.resolve()
				: new Promise<void>((resolve, reject) => {
						let settled = false;
						const done = () => { if (!settled) { settled = true; resolve(); } };
						computeShader.onCompiled = () => {
							computeShader.onCompiled = null;
							done();
						};
						computeShader.onError = (_effect, errors) => {
							computeShader.onError = null;
							if (!settled) { settled = true; reject(new Error(errors ?? 'Compute shader compilation failed')); }
						};
						// Fallback polling in case onCompiled is never fired
						const poll = () => {
							if (settled) return;
							if (computeShader.isReady()) { done(); return; }
							requestAnimationFrame(poll);
						};
						requestAnimationFrame(poll);
					});

		const resources: WebGpuCountryResources = { computeShader, inputStorage, uniformStorage, outputStorage, shaderReadyPromise };

		return {
			vertexCount,
			resources,
			cachedCountryTriangleIndices: flattenCountryIndices(geometries),
			cachedCountryUvCoordinates: flattenCountryUvs(geometries),
		};
	}

	dispose(context: PreparedCountryContext): void {
		const ctx = context as WebGpuCountryContext;
		ctx.resources.inputStorage.dispose();
		ctx.resources.uniformStorage.dispose();
		ctx.resources.outputStorage.dispose();
	}

	async dispatch(
		context: PreparedCountryContext,
		input: FinalCountriesDispatchInput,
	): Promise<FinalCountriesDispatchResult> {
		const ctx = context as WebGpuCountryContext;
		const cs = ctx.resources.computeShader;

		ctx.resources.uniformStorage.update(buildCountryUniformBlock(input));

		cs.setStorageBuffer('input_vertices', ctx.resources.inputStorage);
		cs.setStorageBuffer('uniforms', ctx.resources.uniformStorage);
		cs.setStorageBuffer('output_vertices', ctx.resources.outputStorage);

		await ctx.resources.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(ctx.vertexCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU final-countries dispatch failed');
		}

		const bindableBuffer: BindableBuffer = {
			kind: 'native',
			dataBuffer: ctx.resources.outputStorage.getBuffer(),
			vertexCount: ctx.vertexCount * 3,
		};
		return { kind: 'native', bindableBuffer };
	}
}
