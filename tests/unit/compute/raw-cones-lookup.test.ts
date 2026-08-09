import { describe, expect, it } from 'vitest';
import rawConesWebGpuShader from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import rawConesWebGl2Fragment from '$lib/compute/kernels/raw-cones/webgl2.frag?raw';

describe('raw-cones binary-search integration', () => {
	it('searches sorted city link slices in the WebGPU shader contract', () => {
		expect(rawConesWebGpuShader).toContain('city_link_ranges');
		expect(rawConesWebGpuShader).toContain('while (lower_index < upper_index)');
		expect(rawConesWebGpuShader).toContain('city_links[prev_link_index * 2u + 1u]');
		expect(rawConesWebGpuShader).not.toContain('city_prev_link_index_by_sample');
		expect(rawConesWebGpuShader).not.toContain('city_next_link_index_by_sample');
		expect(rawConesWebGpuShader).not.toContain('for (var link_index = first; link_index <= last; link_index += 1)');
	});

	it('interpolates prev/next link alphas instead of returning road_alpha always', () => {
		expect(rawConesWebGpuShader).toContain('var inf_alpha = prev_alpha;');
		expect(rawConesWebGpuShader).toContain('var sup_alpha = next_alpha;');
		expect(rawConesWebGpuShader).toContain('inf_alpha = prev_alpha;');
		expect(rawConesWebGpuShader).toContain('sup_alpha = next_alpha;');
	});

	it('searches sorted city link ranges in the WebGL2 shader contract', () => {
		expect(rawConesWebGl2Fragment).toContain('u_cityLinkRanges');
		expect(rawConesWebGl2Fragment).toContain('while (lowerIndex < upperIndex)');
		expect(rawConesWebGl2Fragment).toContain('readCityLinkAlpha');
		expect(rawConesWebGl2Fragment).not.toContain('u_cityPrevLinkIndexBySample');
		expect(rawConesWebGl2Fragment).not.toContain('u_cityNextLinkIndexBySample');
		expect(rawConesWebGl2Fragment).not.toContain('for (int linkIndex = first; linkIndex <= last; linkIndex++)');
	});
});