import { describe, expect, it } from 'vitest';
import { computeTpaysCpu } from '$lib/domain/precompute/cpu/country-ray-cast';
import { buildNVectorBuffer } from '$lib/domain/geojson/geometry';
import type { CountryContour, LonLatRadians } from '$lib/domain/geojson/types';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';

const DEG = Math.PI / 180;

/**
 * Build a test scenario:
 * - Square country from (-10°, -10°) to (10°, 10°) in lon/lat
 * - Single city at (0°, 0°) — inside the square
 * - 4 azimuth samples (N, E, S, W)
 */
function buildSquareCountryScenario(): {
	cityLonLatRadians: Float32Array;
	cityCount: number;
	contours: CountryContour[];
	countryContourNVectorBuffer: Float32Array;
	countryContourOffsets: Int32Array;
	countryContourSizes: Int32Array;
	azimuthSampleCount: number;
} {
	const ring: LonLatRadians[] = [
		[-10 * DEG, -10 * DEG],
		[10 * DEG, -10 * DEG],
		[10 * DEG, 10 * DEG],
		[-10 * DEG, 10 * DEG],
	];

	const contours: CountryContour[] = [
		{
			featureIndex: 0,
			contourIndex: 0,
			properties: { name: 'TestCountry' },
			ring,
		},
	];

	const nvecBuffer = buildNVectorBuffer(ring);

	const cityLonLatRadians = new Float32Array([0, 0]);

	return {
		cityLonLatRadians,
		cityCount: 1,
		contours,
		countryContourNVectorBuffer: nvecBuffer,
		countryContourOffsets: new Int32Array([0]),
		countryContourSizes: new Int32Array([4]),
		azimuthSampleCount: 4,
	};
}

describe('country-ray-cast CPU oracle', () => {
	it('returns finite distances for a city inside a square country', () => {
		const input = buildSquareCountryScenario();
		const tPays = computeTpaysCpu(input);

		expect(tPays.length).toBe(4);
		for (let i = 0; i < 4; i++) {
			expect(tPays[i]).toBeGreaterThan(0);
			expect(tPays[i]).toBeLessThan(Infinity);
		}
	});

	it('returns ~1112 km for all 4 cardinal rays from center of 20° square', () => {
		const input = buildSquareCountryScenario();
		const tPays = computeTpaysCpu(input);

		const expectedDistance = 10 * DEG * EARTH_RADIUS_METERS;
		// 5% tolerance accepts chord-approximation error from n-vector edge intersection
		const tolerance = expectedDistance * 0.05;

		for (let i = 0; i < 4; i++) {
			expect(Math.abs(tPays[i] - expectedDistance)).toBeLessThan(tolerance);
		}
	});

	it('returns smaller distance for a city near the country edge', () => {
		const ring: LonLatRadians[] = [
			[-10 * DEG, -10 * DEG],
			[10 * DEG, -10 * DEG],
			[10 * DEG, 10 * DEG],
			[-10 * DEG, 10 * DEG],
		];
		const nvecBuffer = buildNVectorBuffer(ring);

		const input = {
			cityLonLatRadians: new Float32Array([0, 8 * DEG]),
			cityCount: 1,
			contours: [
				{
					featureIndex: 0,
					contourIndex: 0,
					properties: { name: 'TestCountry' },
					ring,
				} as CountryContour,
			],
			countryContourNVectorBuffer: nvecBuffer,
			countryContourOffsets: new Int32Array([0]),
			countryContourSizes: new Int32Array([4]),
			azimuthSampleCount: 4,
		};

		const tPays = computeTpaysCpu(input);

		// All 4 samples: finite, positive
		for (let i = 0; i < 4; i++) {
			expect(tPays[i]).toBeGreaterThan(0);
		}

		// North (bearing 0) should be the shortest (~2° = ~222 km)
		// South (bearing π) should be the longest (~18° = ~2000 km)
		expect(tPays[0]).toBeLessThan(tPays[2]);
		expect(tPays[0]).toBeLessThan(500_000);
		expect(tPays[2]).toBeGreaterThan(1_000_000);

		// East and West should be between North and South (city at lon=0, symmetric)
		expect(tPays[1]).toBeGreaterThan(tPays[0]);
		expect(tPays[1]).toBeLessThan(tPays[2]);
		expect(tPays[3]).toBeGreaterThan(tPays[0]);
		expect(tPays[3]).toBeLessThan(tPays[2]);

		// East and West symmetric (city at lon=0)
		expect(tPays[1]).toBeCloseTo(tPays[3], -3);
	});

	it('returns +inf for a city outside all country contours', () => {
		const ring: LonLatRadians[] = [
			[-10 * DEG, -10 * DEG],
			[10 * DEG, -10 * DEG],
			[10 * DEG, 10 * DEG],
			[-10 * DEG, 10 * DEG],
		];
		const nvecBuffer = buildNVectorBuffer(ring);

		const input = {
			cityLonLatRadians: new Float32Array([20 * DEG, 20 * DEG]),
			cityCount: 1,
			contours: [
				{
					featureIndex: 0,
					contourIndex: 0,
					properties: { name: 'TestCountry' },
					ring,
				} as CountryContour,
			],
			countryContourNVectorBuffer: nvecBuffer,
			countryContourOffsets: new Int32Array([0]),
			countryContourSizes: new Int32Array([4]),
			azimuthSampleCount: 4,
		};

		const tPays = computeTpaysCpu(input);

		for (let i = 0; i < 4; i++) {
			expect(tPays[i]).toBe(Infinity);
		}
	});

	it('handles multiple cities at once', () => {
		const ring: LonLatRadians[] = [
			[-10 * DEG, -10 * DEG],
			[10 * DEG, -10 * DEG],
			[10 * DEG, 10 * DEG],
			[-10 * DEG, 10 * DEG],
		];
		const nvecBuffer = buildNVectorBuffer(ring);

		// Two cities: one inside (0°,0°), one outside (20°,20°)
		const input = {
			cityLonLatRadians: new Float32Array([0, 0, 20 * DEG, 20 * DEG]),
			cityCount: 2,
			contours: [
				{
					featureIndex: 0,
					contourIndex: 0,
					properties: { name: 'TestCountry' },
					ring,
				} as CountryContour,
			],
			countryContourNVectorBuffer: nvecBuffer,
			countryContourOffsets: new Int32Array([0]),
			countryContourSizes: new Int32Array([4]),
			azimuthSampleCount: 4,
		};

		const tPays = computeTpaysCpu(input);

		expect(tPays.length).toBe(8);

		// First city (inside): finite distances
		for (let i = 0; i < 4; i++) {
			expect(tPays[i]).toBeGreaterThan(0);
			expect(tPays[i]).toBeLessThan(Infinity);
		}

		// Second city (outside): all infinite
		for (let i = 4; i < 8; i++) {
			expect(tPays[i]).toBe(Infinity);
		}
	});
});
