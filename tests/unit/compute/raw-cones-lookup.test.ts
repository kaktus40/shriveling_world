import { describe, expect, it } from 'vitest';
import rawConesWebGpuShader from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import rawConesWebGl2Fragment from '$lib/compute/kernels/raw-cones/webgl2.frag?raw';

describe('raw-cones lookup integration', () => {
	it('uses prev/next lookup tables in the WebGPU shader contract', () => {
		expect(rawConesWebGpuShader).toContain('city_prev_link_index_by_sample');
		expect(rawConesWebGpuShader).toContain('city_next_link_index_by_sample');
		expect(rawConesWebGpuShader).not.toContain('cities_dict');
		expect(rawConesWebGpuShader).not.toContain('for (var link_index = first; link_index <= last; link_index += 1)');
	});

	it('uses prev/next lookup tables in the WebGL2 shader contract', () => {
		expect(rawConesWebGl2Fragment).toContain('u_cityPrevLinkIndexBySample');
		expect(rawConesWebGl2Fragment).toContain('u_cityNextLinkIndexBySample');
		expect(rawConesWebGl2Fragment).not.toContain('u_citiesDict');
		expect(rawConesWebGl2Fragment).not.toContain('for (int linkIndex = first; linkIndex <= last; linkIndex++)');
	});
});
