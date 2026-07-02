import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';
import type { BindableBuffer } from './types';

// Register WebGPU compute shader extensions (side-effect barrel import)
import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

/** Description of a persistent WebGPU compute kernel backed by a Babylon ComputeShader. */
export interface WebGpuKernelDescriptor {
	readonly name: string;
	readonly wgsl: string;
	readonly bindingsMapping: ComputeBindingMapping;
	readonly entryPoint?: string;
}

/**
 * WebGPU compute backend. Hosts `ComputeShader` kernels on the renderer's own
 * `WebGPUEngine` (shared device) and produces `StorageBuffer`s that Babylon can
 * bind directly as vertex buffers, removing the compute→render readback.
 *
 * The backend only owns the boilerplate (shader compilation, storage-buffer
 * allocation, binding). Kernel WGSL sources and binding layouts are provided by
 * the callers (final-countries in R4, cones/curves later).
 */
export class WebGpuComputeBackend {
	readonly profile = 'webgpu' as const;

	constructor(private readonly engine: WebGPUEngine) {}

	getEngine(): WebGPUEngine {
		return this.engine;
	}

	/** Allocates a storage buffer that is also readable as a vertex buffer. */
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

	/** Compiles a WGSL kernel into a persistent ComputeShader. */
	createComputeShader(descriptor: WebGpuKernelDescriptor): ComputeShader {
		return new ComputeShader(
			descriptor.name,
			this.engine,
			{ computeSource: descriptor.wgsl },
			{
				bindingsMapping: descriptor.bindingsMapping,
				entryPoint: descriptor.entryPoint ?? 'main',
			},
		);
	}

	/** Wraps a computed storage buffer as a directly bindable output. */
	asBindable(storageBuffer: StorageBuffer, vertexCount: number): BindableBuffer {
		return { kind: 'native', dataBuffer: storageBuffer.getBuffer(), vertexCount };
	}
}
