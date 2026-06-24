import { describe, expect, it } from 'vitest';
import { createWebGl2BackendState } from '$lib/compute/webgl2';
import { createWebGpuBackendState } from '$lib/compute/webgpu';

describe('gpu backend shells', () => {
	it('expose final-countries in both browser GPU profiles', () => {
		const webgl2 = createWebGl2BackendState();
		const webgpu = createWebGpuBackendState();

		expect(webgl2.profile).toBe('webgl2');
		expect(webgpu.profile).toBe('webgpu');
		expect(webgl2.passes.map((pass) => pass.name)).toContain('final-countries');
		expect(webgpu.passes.map((pass) => pass.name)).toContain('final-countries');
	});
});
