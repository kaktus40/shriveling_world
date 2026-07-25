import { describe, expect, it } from 'vitest';
import {
	buildFinalConeUvs,
	extractCitySummitsEcefFromMatrices,
	selectFinalConeRimSource,
} from '$lib/compute/shared/final-cone-rim';

describe('final cone rim helper', () => {
	it('extracts city summits from packed matrices', () => {
		const cityMatrices = new Float32Array([
			1, 0, 0, 0,
			0, 1, 0, 0,
			0, 0, 1, 0,
			10, 20, 30, 1,
			1, 0, 0, 0,
			0, 1, 0, 0,
			0, 0, 1, 0,
			40, 50, 60, 1,
		]);

		expect(Array.from(extractCitySummitsEcefFromMatrices(cityMatrices, 2))).toEqual([
			10, 20, 30,
			40, 50, 60,
		]);
	});

	it('reconstructs the final rim from tCones when restrictions are active', () => {
		const citySummitsEcef = new Float32Array([10, 20, 30]);
		const rawConeRimEcef = new Float32Array([
			13, 20, 30, 1,
			10, 24, 30, 1,
		]);
		const selected = selectFinalConeRimSource(
			{ cityCount: 1, azimuthSampleCount: 2, tCones: new Float32Array([6, 2]) },
			rawConeRimEcef,
			citySummitsEcef,
			new Float32Array([5, 7]),
			'cones-only',
		);

		expect(Array.from(selected)).toEqual([
			16, 20, 30, 1,
			10, 22, 30, 1,
		]);
	});

	it('keeps the raw rim for raw and country-only modes', () => {
		const citySummitsEcef = new Float32Array([10, 20, 30]);
		const rawConeRimEcef = new Float32Array([
			13, 20, 30, 1,
			10, 24, 30, 1,
		]);

		expect(
			selectFinalConeRimSource(undefined, rawConeRimEcef, citySummitsEcef, undefined, 'raw'),
		).toBe(rawConeRimEcef);
		expect(
			selectFinalConeRimSource(undefined, rawConeRimEcef, citySummitsEcef, new Float32Array([5, 7]), 'country-only'),
		).toEqual(new Float32Array([15, 20, 30, 1, 10, 27, 30, 1]));
	});

	it('uses the reconstructed rim for country-and-cones mode', () => {
		const citySummitsEcef = new Float32Array([10, 20, 30]);
		const rawConeRimEcef = new Float32Array([
			13, 20, 30, 1,
			10, 24, 30, 1,
		]);
		const selected = selectFinalConeRimSource(
			{ cityCount: 1, azimuthSampleCount: 2, tCones: new Float32Array([6, 2]) },
			rawConeRimEcef,
			citySummitsEcef,
			new Float32Array([5, 7]),
			'country-and-cones',
		);

		expect(Array.from(selected)).toEqual([
			15, 20, 30, 1,
			10, 22, 30, 1,
		]);
	});

	it('builds apex and rim UVs from ECEF positions', () => {
		const citySummitsEcef = new Float32Array([1, 0, 0]);
		const rimEcef = new Float32Array([
			0, 1, 0, 1,
			0, 0, 1, 1,
		]);

		const uvs = buildFinalConeUvs(1, 2, citySummitsEcef, rimEcef);

		expect(uvs).toHaveLength(6);
		expect(Array.from(uvs.slice(0, 2))).toEqual([0.5, 0.5]);
		expect(uvs[2]).toBeCloseTo(0.25, 6);
		expect(uvs[3]).toBeCloseTo(0.5, 6);
	});
});
