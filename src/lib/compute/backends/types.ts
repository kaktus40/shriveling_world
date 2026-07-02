import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';
import type { ComputeBackendProfile } from '$lib/compute/core';

/** Browser GPU capabilities detected at launch. */
export interface ComputeGpuCapabilities {
	readonly webgpu: boolean;
	readonly webgl2: boolean;
}

/**
 * Compute output buffer that the Babylon renderer can consume.
 *
 * - `float32`: CPU-resident data, injected via `updateVerticesData` (oracle or
 *   readback path).
 * - `native`: GPU-resident `DataBuffer` that Babylon can bind directly as a
 *   `VertexBuffer` (no readback). The same `DataBuffer` abstraction covers both
 *   WebGPU (`WebGPUDataBuffer`) and WebGL2 (`WebGLDataBuffer`).
 */
export type BindableBuffer =
	| { readonly kind: 'float32'; readonly data: Float32Array }
	| { readonly kind: 'native'; readonly dataBuffer: DataBuffer; readonly vertexCount: number };

/** Identifies the engine a backend runs on. */
export type EngineProfile = ComputeBackendProfile;

/** Handle wrapping a Babylon engine created for a given profile. */
export interface BabylonEngineHandle {
	readonly profile: EngineProfile;
	readonly engine: import('@babylonjs/core/Engines/abstractEngine').AbstractEngine;
	dispose(): void;
}

/** Factory that creates the Babylon engine matching a profile. */
export type BabylonEngineFactory = (
	profile: EngineProfile,
	canvas: HTMLCanvasElement | OffscreenCanvas,
) => Promise<BabylonEngineHandle>;
