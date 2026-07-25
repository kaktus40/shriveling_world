import { describe, expect, it } from 'vitest';
import { BabylonEngineRegistry, type BabylonEngineFactory } from '$lib/compute/backends';
import { probeGpuCapabilities } from '../../helpers/gpu-capabilities';

describe('GPU capability probe', () => {
	it('reports no GPU capability in a node environment without navigator/window GPU features', () => {
		const capabilities = probeGpuCapabilities();
		expect(capabilities.webgpu).toBe(false);
		expect(capabilities.webgl2).toBe(false);
	});
});

describe('Babylon engine registry', () => {
	function createMockFactory(): { factory: BabylonEngineFactory; dispose: (spy: { calls: number }) => void } {
		const disposals: Record<string, number> = {};
		const factory: BabylonEngineFactory = async (profile) => ({
			profile,
			engine: { profile, disposed: false } as never,
			dispose(): void {
				disposals[profile] = (disposals[profile] ?? 0) + 1;
			},
		});
		return {
			factory,
			dispose: (spy) => {
				spy.calls = Object.values(disposals).reduce((sum, value) => sum + value, 0);
			},
		};
	}

	it('creates an engine on first obtain and reuses the same handle afterwards', async () => {
		const registry = new BabylonEngineRegistry(createMockFactory().factory);
		const canvas = {} as HTMLCanvasElement;
		const first = await registry.obtain('webgpu', canvas);
		const second = await registry.obtain('webgpu', canvas);
		expect(second).toBe(first);
		expect(registry.get('webgpu')).toBe(first);
	});

	it('keeps distinct handles per profile', async () => {
		const registry = new BabylonEngineRegistry(createMockFactory().factory);
		const canvas = {} as HTMLCanvasElement;
		const webgpu = await registry.obtain('webgpu', canvas);
		const webgl2 = await registry.obtain('webgl2', canvas);
		expect(webgpu).not.toBe(webgl2);
		expect(registry.get('webgpu')?.profile).toBe('webgpu');
		expect(registry.get('webgl2')?.profile).toBe('webgl2');
	});

	it('disposes only the requested profile handle and recreates it on next obtain', async () => {
		const registry = new BabylonEngineRegistry(createMockFactory().factory);
		const canvas = {} as HTMLCanvasElement;
		const first = await registry.obtain('webgpu', canvas);
		registry.dispose('webgpu');
		expect(registry.get('webgpu')).toBeUndefined();
		const second = await registry.obtain('webgpu', canvas);
		expect(second).not.toBe(first);
		expect(registry.get('webgl2')).toBeUndefined();
	});

	it('disposes every handle when no profile is provided', async () => {
		const registry = new BabylonEngineRegistry(createMockFactory().factory);
		const canvas = {} as HTMLCanvasElement;
		await registry.obtain('webgpu', canvas);
		await registry.obtain('webgl2', canvas);
		registry.dispose();
		expect(registry.get('webgpu')).toBeUndefined();
		expect(registry.get('webgl2')).toBeUndefined();
	});
});
