import { describe, expect, it } from 'vitest';
import { projectFinalCountryGeometry } from '$lib/application/app';

describe('country finalization', () => {
	it('projects final country vertices without changing stable topology buffers', () => {
		const projected = projectFinalCountryGeometry({
			source: {
				sourceFeatureId: 0,
				sourceContourId: 0,
				vertices: new Float32Array([0, 0, 0, 0, 0, 0]),
				uvs: new Float32Array([0, 0, 1, 1]),
				indexes: new Uint32Array([0, 1, 1]),
				bottomVertexCount: 1,
				extruded: {
					begin: 0,
					end: 0,
				},
			},
			projectionStart: 'none',
			projectionEnd: 'none',
			projectionPercent: 0,
			extrusionPercent: 50,
		});

		expect(projected.positions).toHaveLength(6);
		expect(projected.indices).toEqual(new Uint32Array([0, 1, 1]));
		expect(projected.uvs).toEqual(new Float32Array([0, 0, 1, 1]));
		expect(projected.positions[0]).not.toBe(projected.positions[3]);
	});
});
