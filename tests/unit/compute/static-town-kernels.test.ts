import { describe, expect, it } from 'vitest';
import webgpuStaticTownSource from '$lib/compute/kernels/static-town/webgpu.wgsl?raw';
import webgl2StaticTownMatricesSource from '$lib/compute/kernels/static-town/webgl2-matrices.frag?raw';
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
] as const;

describe('static town GPU kernel contracts', () => {
	it('keeps shared static-town buffer layouts aligned with CPU strides', () => {
	expect(STATIC_TOWN_BUFFER_NAMES).toEqual([
		'cityLonLatRadians',
		'cityNed2EcefMatrices',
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

	it('declares WebGPU static-town matrix outputs', () => {
		expect(webgpuStaticTownSource).toContain('@compute @workgroup_size(64, 1, 1)');
		expect(webgpuStaticTownSource).toContain('var<storage, read> city_lon_lat');
		expect(webgpuStaticTownSource).toContain('var<storage, read_write> city_matrices');
		expect(webgpuStaticTownSource).toContain('spherical_to_cartesian');
		expect(webgpuStaticTownSource).not.toContain('pair_invariants');
		expect(webgpuStaticTownSource).not.toContain('pair_sector_indexes');
		expect(webgpuStaticTownSource).not.toContain('pair_curve_controls');
	});

	it('declares WebGL2 static-town fragment shader outputs', () => {
		expect(webgl2StaticTownMatricesSource).toContain('uniform sampler2D u_cityLonLat');
		expect(webgl2StaticTownMatricesSource).toContain('out vec4 fragColor');
		expect(webgl2StaticTownMatricesSource).toContain('gl_FragCoord');
	});
});
