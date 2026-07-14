import { describe, expect, it } from 'vitest';
import { APP_DEFAULT_PROJECTION_SETTINGS, disposeCountryFinalizationRuntime, projectFinalCountryGeometry, projectFinalCountries } from '$lib/application/app';
import type { PreparedCountryContext } from '$lib/compute/backends/compute-backend';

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

	it('reuses the prepared country runtime until explicit dispose', async () => {
		let prepareCount = 0;
		let disposeCount = 0;
		let dispatchCount = 0;
		const kernel = {
			profile: 'webgl2' as const,
			prepare(): PreparedCountryContext {
				prepareCount += 1;
				return {
					vertexCount: 2,
					cachedCountryTriangleIndices: new Uint32Array([0, 1, 1]),
					cachedCountryUvCoordinates: new Float32Array([0, 0, 1, 1]),
				};
			},
			dispose(): void {
				disposeCount += 1;
			},
			async dispatch() {
				dispatchCount += 1;
				return { kind: 'float32' as const, data: new Float32Array([0, 0, 0, 1, 1, 1]) };
			},
		};

		const input = {
			countryGeometries: [
				{
					sourceFeatureId: 0,
					sourceContourId: 0,
					vertices: new Float32Array([0, 0, 0, 0, 0, 0]),
					uvs: new Float32Array([0, 0, 1, 1]),
					indexes: new Uint32Array([0, 1, 1]),
					bottomVertexCount: 1,
					extruded: { begin: 0, end: 0 },
				},
			],
			profile: 'webgl2' as const,
			projectionStart: 'none' as const,
			projectionEnd: 'none' as const,
			projectionPercent: 0,
			projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
			projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
			extrusionPercent: 0,
			kernel,
		};

		await projectFinalCountries(input);
		await projectFinalCountries(input);
		expect(prepareCount).toBe(1);
		expect(dispatchCount).toBe(2);
		expect(disposeCount).toBe(0);

		disposeCountryFinalizationRuntime();
		expect(disposeCount).toBe(1);
		await projectFinalCountries(input);
		expect(prepareCount).toBe(2);
	});
});
