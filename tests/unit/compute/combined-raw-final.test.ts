import { describe, expect, it } from 'vitest';
import combinedRawFinalWebGl2Source from '$lib/compute/kernels/combined-raw-final/webgl2.vert?raw';
import combinedRawFinalWebGpuSource from '$lib/compute/kernels/combined-raw-final/webgpu.wgsl?raw';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import {
	buildCombinedRawFinalUniformBlock,
	type CombinedRawFinalInputUniforms,
} from '$lib/compute/shared/final-cone-geometry';

function buildUniformInput(): CombinedRawFinalInputUniforms {
	return {
		cityCount: 2,
		azimuthSampleCount: 3,
		restrictionMode: 3,
		coneLengthMeters: 700_000,
		userScale: 2,
		projectionStart: 'none',
		projectionEnd: 'none',
		projectionPercent: 100,
		projectionStartSettings: {
			globeRadius: 1,
			referenceLongitudeRadians: 0,
			referenceLatitudeRadians: 0,
			referenceHeightMeters: 0,
			standardParallel1Radians: 0,
			standardParallel2Radians: 0,
			zCoefficient: 1,
		},
		projectionEndSettings: {
			globeRadius: 1,
			referenceLongitudeRadians: 0,
			referenceLatitudeRadians: 0,
			referenceHeightMeters: 0,
			standardParallel1Radians: 0,
			standardParallel2Radians: 0,
			zCoefficient: 1,
		},
	};
}

describe('combined raw-final cone contract', () => {
	it('packs coneLengthMeters into the shared uniform block', () => {
		const uniforms = buildCombinedRawFinalUniformBlock(buildUniformInput());

		expect(uniforms).toHaveLength(28);
		expect(Array.from(uniforms.slice(0, 4))).toEqual([6, 2, 3, 3]);
		expect(uniforms[4]).toBe(700_000);
		expect(uniforms[5]).toBe(2);
		expect(uniforms[6]).toBe(EARTH_RADIUS_METERS);
	});

	it('uses coneLengthMeters as the final-rim base in both kernels', () => {
		expect(combinedRawFinalWebGpuSource).toContain('var t_effectif = cone_length_meters;');
		expect(combinedRawFinalWebGpuSource).not.toContain('let t_raw =');
		expect(combinedRawFinalWebGl2Source).toContain('float tEffectif = u_coneParams.x;');
		expect(combinedRawFinalWebGl2Source).not.toContain('float tRaw =');
	});
});
