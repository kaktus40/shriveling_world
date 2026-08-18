import { describe, expect, it } from 'vitest';
import rawConesWebGpuShader from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import rawConesWebGl2Fragment from '$lib/compute/kernels/raw-cones/webgl2.frag?raw';

describe('raw-cones linear-scan integration', () => {
	it('scans each city link slice linearly in the WebGPU shader contract', () => {
		expect(rawConesWebGpuShader).toContain('city_link_ranges');
		expect(rawConesWebGpuShader).toContain('for (var k: u32 = 0u; k < link_count; k = k + 1u)');
		expect(rawConesWebGpuShader).toContain('city_links[link_index * 2u + 1u]');
		expect(rawConesWebGpuShader).toContain('min(inf_alpha, link_alpha)');
		expect(rawConesWebGpuShader).toContain('min(sup_alpha, link_alpha)');
		expect(rawConesWebGpuShader).not.toContain('while (lower_index < upper_index)');
	});

	it('interpolates prev/next link alphas instead of returning road_alpha always', () => {
		expect(rawConesWebGpuShader).toContain('var inf_alpha = road_alpha;');
		expect(rawConesWebGpuShader).toContain('var sup_alpha = road_alpha;');
		expect(rawConesWebGpuShader).toContain('inf_alpha = link_alpha;');
		expect(rawConesWebGpuShader).toContain('sup_alpha = link_alpha;');
	});

	it('scans each city link slice linearly in the WebGL2 shader contract', () => {
		expect(rawConesWebGl2Fragment).toContain('u_cityLinkRanges');
		expect(rawConesWebGl2Fragment).toContain('for (uint k = 0u; k < linkCount; k++)');
		expect(rawConesWebGl2Fragment).toContain('readCityLinkAlpha');
		expect(rawConesWebGl2Fragment).toContain('min(infAlpha, linkAlpha)');
		expect(rawConesWebGl2Fragment).not.toContain('while (lowerIndex < upperIndex)');
	});
});
