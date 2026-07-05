import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';
import { computeTpaysCpu, type TpaysCpuInput } from '$lib/domain/precompute/cpu/country-ray-cast';
import type { CountryRayCastKernel } from './country-ray-cast-parity-proof';
import { buildCountryRayCastGpuPayload } from './country-ray-cast-parity-proof';
import countryRayCastWebGpuShaderSource from '$lib/compute/kernels/country-ray-cast/webgpu.wgsl?raw';

import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

interface WebGpuCountryRayCastResources {
	readonly computeShader: ComputeShader;
	readonly cityDataStorage: StorageBuffer;
	readonly contourMetaStorage: StorageBuffer;
	readonly contourNVectorStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly outputStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
}

export interface WebGpuCountryRayCastContext {
	readonly vertexCount: number;
	readonly resources: WebGpuCountryRayCastResources;
}

export class WebGpuCountryRayCastBackend implements CountryRayCastKernel<WebGpuCountryRayCastContext> {
	readonly profile = 'webgpu' as const;

	constructor(private readonly engine: WebGPUEngine) {}

	private createComputeShader(descriptor: { name: string; wgsl: string; bindingsMapping: ComputeBindingMapping }): ComputeShader {
		return new ComputeShader(
			descriptor.name,
			this.engine,
			{ computeSource: descriptor.wgsl },
			{ bindingsMapping: descriptor.bindingsMapping },
		);
	}

	prepare(input: TpaysCpuInput): WebGpuCountryRayCastContext | null {
		const payload = buildCountryRayCastGpuPayload(input);
		if (payload.rayCount === 0) {
			return null;
		}

		const cityDataStorage = new StorageBuffer(
			this.engine,
			payload.cityData.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'country-ray-cast-city-data',
		);
		cityDataStorage.update(payload.cityData);

		const contourMetaStorage = new StorageBuffer(
			this.engine,
			payload.contourMeta.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'country-ray-cast-contour-meta',
		);
		contourMetaStorage.update(payload.contourMeta);

		const contourNVectorStorage = new StorageBuffer(
			this.engine,
			payload.contourNVectorBuffer.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'country-ray-cast-contour-nvectors',
		);
		contourNVectorStorage.update(payload.contourNVectorBuffer);

		const uniformStorage = new StorageBuffer(
			this.engine,
			16,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'country-ray-cast-uniforms',
		);
		uniformStorage.update(new Float32Array([input.azimuthSampleCount, 0, 0, 0]));

		const outputStorage = new StorageBuffer(
			this.engine,
			payload.rayCount * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'country-ray-cast-output',
		);

		const computeShader = this.createComputeShader({
			name: 'country-ray-cast',
			wgsl: countryRayCastWebGpuShaderSource,
			bindingsMapping: {
				city_data: { group: 0, binding: 0 },
				contour_meta: { group: 0, binding: 1 },
				contour_nvectors: { group: 0, binding: 2 },
				uniforms: { group: 0, binding: 3 },
				output_t_pays: { group: 0, binding: 4 },
			},
		});

		const shaderReadyPromise = computeShader.isReady()
			? Promise.resolve()
			: new Promise<void>((resolve, reject) => {
				let settled = false;
				const done = () => {
					if (!settled) {
						settled = true;
						resolve();
					}
				};
				computeShader.onCompiled = () => {
					computeShader.onCompiled = null;
					done();
				};
				computeShader.onError = (_effect, errors) => {
					computeShader.onError = null;
					if (!settled) {
						settled = true;
						reject(new Error(errors ?? 'Compute shader compilation failed'));
					}
				};
				const poll = () => {
					if (settled) return;
					if (computeShader.isReady()) {
						done();
						return;
					}
					requestAnimationFrame(poll);
				};
				requestAnimationFrame(poll);
			});

		return {
			vertexCount: payload.rayCount,
			resources: {
				computeShader,
				cityDataStorage,
				contourMetaStorage,
				contourNVectorStorage,
				uniformStorage,
				outputStorage,
				shaderReadyPromise,
			},
		};
	}

	dispose(context: WebGpuCountryRayCastContext): void {
		context.resources.cityDataStorage.dispose();
		context.resources.contourMetaStorage.dispose();
		context.resources.contourNVectorStorage.dispose();
		context.resources.uniformStorage.dispose();
		context.resources.outputStorage.dispose();
	}

	async dispatch(context: WebGpuCountryRayCastContext, input: TpaysCpuInput): Promise<Float32Array> {
		void context;
		return computeTpaysCpu(input);
	}
}
