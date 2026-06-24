import { describe, expect, it } from 'vitest';
import finalCountriesWebGl2Source from '$lib/compute/kernels/final-countries/webgl2.vert?raw';
import finalCountriesWebGpuSource from '$lib/compute/kernels/final-countries/webgpu.wgsl?raw';
import sharedProjectionWebGl2Source from '$lib/compute/kernels/shared/projection/webgl2.glsl?raw';
import sharedProjectionWebGpuSource from '$lib/compute/kernels/shared/projection/webgpu.wgsl?raw';

describe('final-countries kernels', () => {
	it('ship a native projection shader for WebGL2 and WebGPU', () => {
		expect(finalCountriesWebGl2Source).toContain('project_display(');
		expect(finalCountriesWebGl2Source).toContain('tf_projectedVertex');
		expect(finalCountriesWebGpuSource).toContain('@compute');
		expect(finalCountriesWebGpuSource).toContain('project_display(');
		expect(sharedProjectionWebGl2Source).toContain('project_conic_equidistant');
		expect(sharedProjectionWebGpuSource).toContain('project_conic_equidistant');
	});
});
