import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { ComputeBackendProfile } from '$lib/compute/core';
import type { BabylonEngineFactory, BabylonEngineHandle, EngineProfile } from './types';
import type { GpuContext } from './gpu-context';

const ENGINE_CONTEXT_OPTIONS = {
	antialias: true,
	alpha: true,
	stencil: true,
	preserveDrawingBuffer: true,
} as const;

async function createWebGlEngineFromContext(context: GpuContext): Promise<AbstractEngine> {
	if (!context.gl) {
		throw new Error('createWebGlEngineFromContext: GpuContext missing WebGL2RenderingContext');
	}
	const { Engine } = await import('@babylonjs/core/Engines/engine');
	return new Engine(context.gl, true, {
		preserveDrawingBuffer: true,
		stencil: true,
		antialias: true,
		powerPreference: 'high-performance',
	});
}

async function createWebGpuEngineFromContext(context: GpuContext): Promise<AbstractEngine> {
	if (!context.device) {
		throw new Error('createWebGpuEngineFromContext: GpuContext missing GPUDevice');
	}
	const { WebGPUEngine } = await import('@babylonjs/core/Engines/webgpuEngine');
	const engine = new WebGPUEngine(context.canvas, {
		antialias: true,
		enableAllFeatures: true,
		device: context.device
	});
	await engine.initAsync();
	return engine;
}

/**
 * Creates the Babylon engine that matches a compute profile.
 *
 * `webgpu` resolves to a `WebGPUEngine` (hosting the WebGPU compute shaders on
 * the same device as the renderer); `webgl2` resolves to a WebGL `Engine`.
 * 
 * DEPRECATED: Creates its own GPU context internally. Use createBabylonEngineOnContext
 * with a pre-created GpuContext for explicit lifecycle control.
 */
export const createBabylonEngine: BabylonEngineFactory = async (profile, canvas) => {
	const engine =
		profile === 'webgpu'
			? await createWebGpuEngineFromCanvas(canvas)
			: await createWebGlEngineFromCanvas(canvas);
	return {
		profile,
		engine,
		dispose(): void {
			engine.dispose();
		},
	};
};

/**
 * Creates a Babylon engine using an EXTERNALLY MANAGED GpuContext.
 * 
 * This is the preferred API for explicit GPU context lifecycle control.
 * The caller owns the GpuContext and must call destroyGpuContext() when done.
 */
export async function createBabylonEngineOnContext(
	profile: EngineProfile,
	context: GpuContext
): Promise<BabylonEngineHandle> {
	const engine =
		profile === 'webgpu'
			? await createWebGpuEngineFromContext(context)
			: await createWebGlEngineFromContext(context);
	return {
		profile,
		engine,
		dispose(): void {
			engine.dispose();
		},
	};
}

// Legacy internal functions (kept for createBabylonEngine backward compatibility)
async function createWebGlEngineFromCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<AbstractEngine> {
	const htmlCanvas = canvas as HTMLCanvasElement;
	const gl2 = htmlCanvas.getContext('webgl2', ENGINE_CONTEXT_OPTIONS) as WebGL2RenderingContext | null;
	const webgl1 = gl2
		? null
		: (htmlCanvas.getContext('webgl', ENGINE_CONTEXT_OPTIONS) as WebGLRenderingContext | null);
	const gl = gl2 ?? webgl1;
	if (!gl) {
		throw new Error('Babylon engine creation failed: no WebGL context available on the canvas.');
	}
	const { Engine } = await import('@babylonjs/core/Engines/engine');
	return new Engine(gl, true, {
		preserveDrawingBuffer: true,
		stencil: true,
		antialias: true,
		powerPreference: 'high-performance',
	});
}

async function createWebGpuEngineFromCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<AbstractEngine> {
	const { WebGPUEngine } = await import('@babylonjs/core/Engines/webgpuEngine');
	const engine = new WebGPUEngine(canvas, {
		antialias: true,
		enableAllFeatures: true,
	});
	await engine.initAsync();
	return engine;
}

/**
 * Persistent registry of Babylon engines, keyed by profile.
 *
 * Engines survive profile switches so compiled compute pipelines stay warm. At
 * most one engine is active (rendering) at a time; the others, when present,
 * only hold their warm pipelines.
 */
export class BabylonEngineRegistry {
	private readonly handles = new Map<EngineProfile, BabylonEngineHandle>();
	/** Tracks in-flight obtain() calls so reassign() can await a pending warm-up. */
	private readonly pending = new Map<EngineProfile, Promise<BabylonEngineHandle>>();

	private readonly factory: BabylonEngineFactory;

	constructor(factory: BabylonEngineFactory = createBabylonEngine) {
		this.factory = factory;
	}

	/** Returns the handle for the profile, creating it on first use. */
	async obtain(
		profile: ComputeBackendProfile,
		canvas: HTMLCanvasElement | OffscreenCanvas,
	): Promise<BabylonEngineHandle> {
		const existing = this.handles.get(profile);
		if (existing) {
			return existing;
		}
		const inFlight = this.pending.get(profile);
		if (inFlight) {
			return inFlight;
		}
		const promise = this.factory(profile, canvas).then((handle) => {
			this.handles.set(profile, handle);
			this.pending.delete(profile);
			return handle;
		});
		this.pending.set(profile, promise);
		return promise;
	}

	/** Replaces the handle for a profile with a fresh engine on the given canvas.
	 *  Disposes the previous handle, if one exists. */
	async reassign(
		profile: ComputeBackendProfile,
		canvas: HTMLCanvasElement | OffscreenCanvas,
	): Promise<BabylonEngineHandle> {
		const existing = this.handles.get(profile);
		if (existing) {
			existing.dispose();
			this.handles.delete(profile);
		}
		const handle = await this.factory(profile, canvas);
		this.handles.set(profile, handle);
		return handle;
	}

	/** Returns the already-created handle for the profile, if any. */
	get(profile: ComputeBackendProfile): BabylonEngineHandle | undefined {
		return this.handles.get(profile);
	}

	/** Disposes the handle for one profile (or all when omitted). */
	dispose(profile?: ComputeBackendProfile): void {
		if (profile === undefined) {
			for (const handle of this.handles.values()) {
				handle.dispose();
			}
			this.handles.clear();
			this.pending.clear();
			return;
		}
		const handle = this.handles.get(profile);
		if (handle) {
			handle.dispose();
			this.handles.delete(profile);
		}
		this.pending.delete(profile);
	}
}
