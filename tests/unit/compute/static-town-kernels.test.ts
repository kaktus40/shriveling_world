import { describe, expect, it } from 'vitest';
import webgpuStaticTownSource from '$lib/compute/kernels/static-town/webgpu.wgsl?raw';
import webgl2StaticTownSource from '$lib/compute/kernels/static-town/webgl2.vert?raw';
import {
	CITY_NED2ECEF_MATRIX_STRIDE,
	CITY_PAIR_INVARIANT_STRIDE,
} from '$lib/domain/precompute';
import {
	getStaticTownCurveControlFloatCount,
	getStaticTownMatrixFloatCount,
	getStaticTownPairInvariantFloatCount,
	getStaticTownSectorIndexCount,
	STATIC_TOWN_CURVE_CONTROL_STRIDE,
	STATIC_TOWN_WEBGPU_WORKGROUP_SIZE,
} from '$lib/compute/shared';

const STATIC_TOWN_BUFFER_NAMES = [
	'cityLonLatRadians',
	'cityNed2EcefMatrices',
	'cityPairInvariants',
	'cityPairSectorIndexes',
	'cityPairCurveControlsEcef',
] as const;

describe('static town GPU kernel contracts', () => {
	it('keeps shared static-town buffer layouts aligned with CPU strides', () => {
		expect(STATIC_TOWN_BUFFER_NAMES).toEqual([
			'cityLonLatRadians',
			'cityNed2EcefMatrices',
			'cityPairInvariants',
			'cityPairSectorIndexes',
			'cityPairCurveControlsEcef',
		]);
		expect(CITY_NED2ECEF_MATRIX_STRIDE).toBe(16);
		expect(CITY_PAIR_INVARIANT_STRIDE).toBe(4);
		expect(STATIC_TOWN_CURVE_CONTROL_STRIDE).toBe(16);
		expect(STATIC_TOWN_WEBGPU_WORKGROUP_SIZE).toBe(64);

		expect(getStaticTownMatrixFloatCount(3)).toBe(48);
		expect(getStaticTownPairInvariantFloatCount(3)).toBe(36);
		expect(getStaticTownSectorIndexCount(3)).toBe(9);
		expect(getStaticTownCurveControlFloatCount(3)).toBe(144);
	});

	it('declares WebGPU static-town matrix, pair, sector, and curve outputs', () => {
		expect(webgpuStaticTownSource).toContain('@compute @workgroup_size(64, 1, 1)');
		expect(webgpuStaticTownSource).toContain('var<storage, read> city_lon_lat');
		expect(webgpuStaticTownSource).toContain('var<storage, read_write> city_matrices');
		expect(webgpuStaticTownSource).toContain('var<storage, read_write> pair_invariants');
		expect(webgpuStaticTownSource).toContain('var<storage, read_write> pair_sector_indexes');
		expect(webgpuStaticTownSource).toContain('var<storage, read_write> pair_curve_controls');
		expect(webgpuStaticTownSource).toContain('spherical_to_cartesian');
		expect(webgpuStaticTownSource).toContain('midpoint_on_sphere');
	});

	it('declares WebGL2 static-town transform-feedback outputs', () => {
		expect(webgl2StaticTownSource).toContain('uniform sampler2D u_cityLonLat');
		expect(webgl2StaticTownSource).toContain('out vec4 outCityMatrix0');
		expect(webgl2StaticTownSource).toContain('out vec4 outCityMatrix3');
		expect(webgl2StaticTownSource).toContain('out vec4 outPairInvariant');
		expect(webgl2StaticTownSource).toContain('flat out uint outPairSectorIndex');
		expect(webgl2StaticTownSource).toContain('out vec4 outCurveP');
		expect(webgl2StaticTownSource).toContain('out vec4 outCurveQ');
		expect(webgl2StaticTownSource).toContain('midpointOnSphere');
	});
});
