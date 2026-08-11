import { describe, expect, it } from 'vitest';
import { computeFusedConesReference, buildNeighborsByCity, type FusedConesReferenceEdge } from '$lib/compute/reference/fused-cones-reference';
import { computeTransportAlpha } from '$lib/domain/data/scientific-precompute-math';

const UNUSED_INDEX = 0xffffffff;

function identityCityMatrix(summit: readonly [number, number, number]): number[] {
	return [
		1, 0, 0, 0,
		0, 1, 0, 0,
		0, 0, 1, 0,
		summit[0], summit[1], summit[2], 1,
	];
}

function buildCityMatrices(summitCoords: readonly (readonly [number, number, number])[]): Float32Array {
	const values: number[] = [];
	for (const summit of summitCoords) {
		values.push(...identityCityMatrix(summit));
	}
	return new Float32Array(values);
}

function buildNeighbors(candidatesByCity: readonly (readonly number[])[]): Map<number, readonly number[]> {
	const neighborLimit = 8;
	const values: number[] = [];
	const counts: number[] = [];
	for (const candidates of candidatesByCity) {
		counts.push(candidates.length);
		for (let index = 0; index < neighborLimit; index += 1) {
			values.push(candidates[index] ?? UNUSED_INDEX);
		}
	}
	return buildNeighborsByCity(new Uint32Array(values), new Uint32Array(counts), neighborLimit);
}

const baseOptions = {
	coneLengthMeters: 1000,
	attenuationRadians: 100,
	azimuthSampleCount: 8,
};

const baseYearlySpeeds = {
	maxSpeed: 300,
	modeSpeeds: new Map<number, number>(),
	roadAlpha: 0,
};

function edge(
	originCityIndex: number,
	destinationCityIndex: number,
	transportModeCode: number,
	partial: Partial<Pick<FusedConesReferenceEdge, 'eYearBegin' | 'eYearEnd'>> = {},
): FusedConesReferenceEdge {
	return { originCityIndex, destinationCityIndex, transportModeCode, ...partial };
}

describe('computeFusedConesReference', () => {
	it('returns an empty buffer for degenerate inputs', () => {
		expect(
			computeFusedConesReference({
				cityMatrices: new Float32Array(0),
				neighborsByCity: new Map(),
				annualEdges: [],
				terrestrialModeCodes: new Set(),
				year: 2000,
				yearlySpeeds: { ...baseYearlySpeeds, modeSpeeds: new Map(baseYearlySpeeds.modeSpeeds) },
				...baseOptions,
			}).length,
		).toBe(0);
	});

	it('builds the raw rim from the NED matrix and keeps tCone equal to raw distance without neighbors', () => {
		const roadAlpha = 0.2;
		const result = computeFusedConesReference({
			cityMatrices: buildCityMatrices([[0, 0, 0]]),
			neighborsByCity: buildNeighbors([[]]),
			annualEdges: [],
			terrestrialModeCodes: new Set(),
			year: 2000,
			yearlySpeeds: { maxSpeed: 300, modeSpeeds: new Map(), roadAlpha },
			...baseOptions,
		});

		expect(result.length).toBe(8 * 4);
		const horizontalLength = 1000 * Math.cos(roadAlpha);
		const expectedRim = [horizontalLength, 0, 1000 * Math.sin(roadAlpha)];
		expect(result[0]).toBeCloseTo(expectedRim[0], 4);
		expect(result[1]).toBeCloseTo(expectedRim[1], 4);
		expect(result[2]).toBeCloseTo(expectedRim[2], 4);
		expect(result[3]).toBeCloseTo(1000, 3);
		for (let rayIndex = 0; rayIndex < 8; rayIndex += 1) {
			expect(result[rayIndex * 4 + 3]).toBeCloseTo(1000, 3);
		}
	});

	it('truncates tCone below raw distance when a neighbor cone blocks the ray', () => {
		// City 1 sits on city 0's +x ray with a tilted cone (its link to city 2
		// gives it a non-zero alpha, so the ray-to-triangle test is not degenerate).
		const result = computeFusedConesReference({
			cityMatrices: buildCityMatrices([[0, 0, 0], [600, 0, 0], [0, 600, 0]]),
			neighborsByCity: buildNeighbors([[1], [0], []]),
			annualEdges: [edge(1, 2, 1)],
			terrestrialModeCodes: new Set([1]),
			year: 2000,
			yearlySpeeds: { ...baseYearlySpeeds, modeSpeeds: new Map([[1, 100]]) },
			...baseOptions,
		});

		const tCone = result[3];
		expect(tCone).toBeLessThan(1000);
		expect(Math.abs(tCone - 600)).toBeLessThan(1);
	});

	it('keeps tCone equal to raw distance when the only neighbor is out of reach', () => {
		const result = computeFusedConesReference({
			cityMatrices: buildCityMatrices([[0, 0, 0], [6000000, 0, 0], [0, 600, 0]]),
			neighborsByCity: buildNeighbors([[1], [0], []]),
			annualEdges: [edge(1, 2, 1)],
			terrestrialModeCodes: new Set([1]),
			year: 2000,
			yearlySpeeds: { ...baseYearlySpeeds, modeSpeeds: new Map([[1, 100]]) },
			...baseOptions,
		});

		expect(result[3]).toBeCloseTo(1000, 3);
	});

	it('covers every city and every ray of the dataset', () => {
		const result = computeFusedConesReference({
			cityMatrices: buildCityMatrices([[0, 0, 0], [600, 40, 50], [0, 600, 0]]),
			neighborsByCity: buildNeighbors([[1, 2], [0, 2], [0, 1]]),
			annualEdges: [],
			terrestrialModeCodes: new Set(),
			year: 2000,
			yearlySpeeds: { ...baseYearlySpeeds, modeSpeeds: new Map(baseYearlySpeeds.modeSpeeds) },
			...baseOptions,
		});

		expect(result.length).toBe(3 * 8 * 4);
	});

	it('builds annualLinks from terrestrial edges with the scientific speed->alpha conversion', () => {
		const modeSpeeds = new Map<number, number>([
			[1, 100],
			[2, 200],
			[3, 300],
		]);
		const result = computeFusedConesReference({
			cityMatrices: buildCityMatrices([[0, 0, 0], [600, 0, 0]]),
			neighborsByCity: buildNeighbors([[], []]),
			annualEdges: [
				edge(0, 1, 1),
				edge(0, 1, 2),
				edge(0, 1, 3, { eYearEnd: 1990 }),
				edge(1, 0, 1, { eYearBegin: 2005 }),
			],
			terrestrialModeCodes: new Set([1, 2, 3]),
			year: 2000,
			yearlySpeeds: { maxSpeed: 300, modeSpeeds, roadAlpha: 0.05 },
			...baseOptions,
		});

		// Both 0 -> 1 edges are kept (no dedup), sharing the same azimuth 0.
		// The stable sort preserves edge order, and the exact-azimuth lookup in
		// selectConeAlphaRadians picks the first-inserted link (mode 1, slower).
		// The inactive edges (eYearEnd 1990, eYearBegin 2005) are excluded.
		const expectedAlpha = computeTransportAlpha(300, 100);
		const horizontalLength = 1000 * Math.cos(expectedAlpha);
		expect(result[0]).toBeCloseTo(horizontalLength, 4);
		expect(result[2]).toBeCloseTo(1000 * Math.sin(expectedAlpha), 4);
	});

	it('falls back to roadAlpha for a city without terrestrial links', () => {
		const roadAlpha = 0.05;
		const result = computeFusedConesReference({
			cityMatrices: buildCityMatrices([[0, 0, 0]]),
			neighborsByCity: buildNeighbors([[]]),
			annualEdges: [],
			terrestrialModeCodes: new Set([1]),
			year: 2000,
			yearlySpeeds: { maxSpeed: 300, modeSpeeds: new Map(), roadAlpha },
			...baseOptions,
		});

		const horizontalLength = 1000 * Math.cos(roadAlpha);
		expect(result[0]).toBeCloseTo(horizontalLength, 4);
		expect(result[2]).toBeCloseTo(1000 * Math.sin(roadAlpha), 4);
	});

	it('excludes non-terrestrial modes from annualLinks', () => {
		const modeSpeeds = new Map<number, number>([
			[1, 100],
			[5, 250],
		]);
		const result = computeFusedConesReference({
			cityMatrices: buildCityMatrices([[0, 0, 0], [600, 0, 0]]),
			neighborsByCity: buildNeighbors([[], []]),
			annualEdges: [edge(0, 1, 1), edge(0, 1, 5)],
			terrestrialModeCodes: new Set([1]),
			year: 2000,
			yearlySpeeds: { maxSpeed: 300, modeSpeeds, roadAlpha: 0.05 },
			...baseOptions,
		});

		const expectedAlpha = computeTransportAlpha(300, 100);
		const horizontalLength = 1000 * Math.cos(expectedAlpha);
		expect(result[0]).toBeCloseTo(horizontalLength, 4);
	});

	it('buildNeighborsByCity drops padded UNUSED_INDEX entries and keeps the selection order', () => {
		const neighborLimit = 4;
		const overlapCandidates = new Uint32Array([
			1, 5, UNUSED_INDEX, UNUSED_INDEX,
			UNUSED_INDEX, UNUSED_INDEX, UNUSED_INDEX, UNUSED_INDEX,
		]);
		const overlapCandidateCounts = new Uint32Array([2, 0]);
		const neighborsByCity = buildNeighborsByCity(overlapCandidates, overlapCandidateCounts, neighborLimit);

		expect(neighborsByCity.get(0)).toEqual([1, 5]);
		expect(neighborsByCity.get(1)).toEqual([]);
	});
});
