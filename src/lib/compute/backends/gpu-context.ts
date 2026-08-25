import type { GPUFeatureName } from 'webgpu';

export type GpuProfile = 'webgpu' | 'webgl2';

export interface GpuContext {
	readonly profile: GpuProfile;
	readonly canvas: HTMLCanvasElement | OffscreenCanvas;
	readonly device?: GPUDevice;
	readonly adapter?: GPUAdapter;
	readonly gl?: WebGL2RenderingContext;
	destroy(): Promise<void> | void;
	isLost?(): boolean;
}

interface CreateGpuContextOptions {
	requiredFeatures?: GPUFeatureName[];
}

async function createWebGpuContext(
	canvas: HTMLCanvasElement | OffscreenCanvas,
	options: CreateGpuContextOptions = {}
): Promise<GpuContext> {
	let adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
	if (!adapter) {
		console.warn('[GPU-CONTEXT] WebGPU adapter unavailable, retrying in 2s...');
		await new Promise(r => setTimeout(r, 2000));
		adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
	}
	if (!adapter) {
		adapter = await navigator.gpu.requestAdapter({ powerPreference: 'low-power' });
	}
	if (!adapter) {
		throw new Error('createWebGpuContext: no WebGPU adapter available (tried high-performance + low-power, after retry)');
	}

	const supportedFeatures = new Set(adapter.features);
	const requestedFeatures = (options.requiredFeatures ?? []).filter((f) => supportedFeatures.has(f));

	const requiredLimits: Record<string, number> = {};
	if (adapter.limits.maxStorageBufferBindingSize > 134_217_728) {
		requiredLimits.maxStorageBufferBindingSize = adapter.limits.maxStorageBufferBindingSize;
	}
	if (adapter.limits.maxBufferSize > 268_435_456) {
		requiredLimits.maxBufferSize = adapter.limits.maxBufferSize;
	}

	const device = await adapter.requestDevice({ requiredFeatures: requestedFeatures, requiredLimits });

	device.lost.then((info) => {
		console.error(`[GPU-LOSS] WebGPU device lost — reason=${info.reason} message=${info.message || '(none)'}`);
	});

	return {
		profile: 'webgpu',
		canvas,
		device,
		adapter,
		destroy() {
			device.destroy();
		},
		isLost: () => false
	};
}

function createWebGl2Context(
	canvas: HTMLCanvasElement | OffscreenCanvas
): GpuContext {
	const htmlCanvas = canvas as HTMLCanvasElement;
	let gl: WebGL2RenderingContext | null = null;
	const attempts: Array<WebGLContextAttributes> = [
		{ antialias: false, alpha: false, desynchronized: true, preserveDrawingBuffer: true, stencil: true, powerPreference: 'high-performance' },
		{ antialias: false, alpha: false, desynchronized: false, preserveDrawingBuffer: true, stencil: true, powerPreference: 'high-performance' },
		{ antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true },
		{ antialias: false } as WebGLContextAttributes,
	];
	for (const attrs of attempts) {
		try {
			gl = htmlCanvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null;
			if (gl) break;
		} catch {}
	}
	if (!gl) {
		gl = htmlCanvas.getContext('webgl2', {}) as WebGL2RenderingContext | null;
	}
	if (!gl) {
		gl = (htmlCanvas.getContext('webgl', {}) as unknown as WebGL2RenderingContext | null);
	}
	if (!gl) {
		throw new Error('createWebGl2Context: WebGL2 context unavailable (tried 5 attribute sets, ANGLE flags may conflict)');
	}

	gl.getExtension('EXT_color_buffer_float');
	gl.getExtension('OES_texture_float_linear');
	gl.getExtension('EXT_color_buffer_integer');
	const loseContextExt = gl.getExtension('WEBGL_lose_context');

	return {
		profile: 'webgl2',
		canvas,
		gl,
		destroy() {
			loseContextExt?.loseContext();
		},
		isLost: () => gl.isContextLost()
	};
}

export async function createGpuContext(
	profile: GpuProfile,
	canvas: HTMLCanvasElement | OffscreenCanvas,
	options: CreateGpuContextOptions = {}
): Promise<GpuContext> {
	return profile === 'webgpu'
		? createWebGpuContext(canvas, options)
		: createWebGl2Context(canvas);
}

export async function destroyGpuContext(context: GpuContext): Promise<void> {
	try {
		await context.destroy();

		if (context.canvas instanceof HTMLCanvasElement) {
			context.canvas.width = 1;
			context.canvas.height = 1;
			if (context.canvas.parentElement) {
				context.canvas.remove();
			}
		}
	} catch (e) {
		console.warn('[GPU-CONTEXT] destroy error:', e);
	}
}