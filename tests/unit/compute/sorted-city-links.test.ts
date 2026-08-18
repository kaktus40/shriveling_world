import { describe, expect, it } from 'vitest';
import { selectConeAlphaRadians } from '$lib/domain/precompute';

const TWO_PI = Math.PI * 2;

function positiveModF32(value: number, modulus: number): number {
	let r = Math.fround(value % modulus);
	if (r < 0) r = Math.fround(r + modulus);
	return r;
}
function smoothstep01F32(value: number): number {
	return value * value * (3.0 - 2.0 * value);
}

/**
 * Independent JS mirror of the raw-cones linear-scan selection
 * (kernels/raw-cones/{webgpu.wgsl,webgl2.frag}): a single pass over each city's
 * (non-sorted) link slice with a min-alpha tie-break on equal azimuths.
 */
function scanSelectAlphaLinear(
	links: Float32Array,
	cityLinkRanges: Uint32Array,
	cityIndex: number,
	azimuthRadians: number,
	roadAlpha: number,
	attenuationRadians: number,
): number {
	const linkOffset = cityLinkRanges[cityIndex * 2] ?? 0;
	const linkCount = cityLinkRanges[cityIndex * 2 + 1] ?? 0;
	if (linkCount === 0) {
		return roadAlpha;
	}

	let infAzimuth = azimuthRadians - TWO_PI;
	let infAlpha = roadAlpha;
	let supAzimuth = azimuthRadians + TWO_PI;
	let supAlpha = roadAlpha;
	let deltaInf = TWO_PI;
	let deltaSup = TWO_PI;

	for (let local = 0; local < linkCount; local += 1) {
		const linkIndex = linkOffset + local;
		const linkAzimuth = links[linkIndex * 2] ?? 0;
		const linkAlpha = links[linkIndex * 2 + 1] ?? 0;

		const distBehind = positiveModF32(azimuthRadians - linkAzimuth, TWO_PI);
		if (distBehind < deltaInf) {
			deltaInf = distBehind;
			infAzimuth = azimuthRadians - distBehind;
			infAlpha = linkAlpha;
		} else if (distBehind === deltaInf) {
			infAlpha = Math.min(infAlpha, linkAlpha);
		}

		const distAhead = positiveModF32(linkAzimuth - azimuthRadians, TWO_PI);
		if (distAhead < deltaSup) {
			deltaSup = distAhead;
			supAzimuth = azimuthRadians + distAhead;
			supAlpha = linkAlpha;
		} else if (distAhead === deltaSup) {
			supAlpha = Math.min(supAlpha, linkAlpha);
		}
	}

	if (deltaInf > attenuationRadians) {
		infAzimuth = azimuthRadians - attenuationRadians;
		infAlpha = roadAlpha;
	}
	if (deltaSup > attenuationRadians) {
		supAzimuth = azimuthRadians + attenuationRadians;
		supAlpha = roadAlpha;
	}

	const t = Math.min(Math.max((azimuthRadians - infAzimuth) / Math.max(supAzimuth - infAzimuth, 1e-6), 0), 1);
	return infAlpha + smoothstep01F32(t) * (supAlpha - infAlpha);
}

function randomAzimuths(count: number, rng: () => number): number[] {
	return Array.from({ length: count }, () => rng() * TWO_PI);
}

function buildFixture(azimuthsByCity: readonly (readonly number[])[], alphaByLink: number[]): {
	links: Float32Array;
	cityLinkRanges: Uint32Array;
} {
	const totalLinks = azimuthsByCity.reduce((sum, city) => sum + city.length, 0);
	const links = new Float32Array(totalLinks * 2);
	const cityLinkRanges = new Uint32Array(azimuthsByCity.length * 2);
	let cursor = 0;
	let linkCursor = 0;
	for (let city = 0; city < azimuthsByCity.length; city += 1) {
		cityLinkRanges[city * 2] = cursor;
		cityLinkRanges[city * 2 + 1] = azimuthsByCity[city].length;
		for (const azimuth of azimuthsByCity[city]) {
			links[cursor * 2] = Math.fround(azimuth);
			links[cursor * 2 + 1] = alphaByLink[linkCursor] ?? 0;
			linkCursor += 1;
			cursor += 1;
		}
	}
	return { links, cityLinkRanges };
}

describe('selectConeAlphaRadians (linear scan, non-sorted links)', () => {
	it('matches the scan semantics on handcrafted edge cases', () => {
		const azimuthsByCity: (readonly number[])[] = [
			[0, Math.PI / 2, Math.PI],
			[1.0],
			[Math.PI * 1.5, Math.PI * 1.2, 0.1],
		];
		const { links, cityLinkRanges } = buildFixture(azimuthsByCity, [0.2, 0.5, 0.9, 0.4, 0.3, 0.8, 0.1]);
		const roadAlpha = 0.7;
		const attenuation = Math.PI / 12;

		for (let sampleCount = 4; sampleCount <= 360; sampleCount *= 2) {
			for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
				for (let city = 0; city < azimuthsByCity.length; city += 1) {
					const azimuth = sampleIndex * TWO_PI / sampleCount;
					const actual = selectConeAlphaRadians({
						links,
						cityLinkRanges,
						cityIndex: city,
						sampleIndex,
						azimuthSampleCount: sampleCount,
						roadAlpha,
						attenuationRadians: attenuation,
					});
					const expected = scanSelectAlphaLinear(links, cityLinkRanges, city, azimuth, roadAlpha, attenuation);
					expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-5);
				}
			}
		}
	});

	it('returns road_alpha for a city with no links', () => {
		const { links, cityLinkRanges } = buildFixture([[1.0], []], [0.4]);
		const actual = selectConeAlphaRadians({
			links,
			cityLinkRanges,
			cityIndex: 1,
			sampleIndex: 0,
			azimuthSampleCount: 8,
			roadAlpha: 0.7,
			attenuationRadians: Math.PI / 12,
		});
		expect(actual).toBe(0.7);
	});

	it('keeps the minimum alpha on equal azimuths (fastest speed), not the last entry', () => {
		// Two links at the same azimuth (0) with different alphas; selection must
		// resolve the tie to the minimum alpha for every sample.
		const { links, cityLinkRanges } = buildFixture([[0.0, 0.0, 0.5]], [0.9, 0.1, 0.5]);
		const roadAlpha = 0.7;
		const attenuation = Math.PI / 12;

		for (let sampleCount = 4; sampleCount <= 360; sampleCount *= 2) {
			for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
				const azimuth = sampleIndex * TWO_PI / sampleCount;
				const actual = selectConeAlphaRadians({
					links,
					cityLinkRanges,
					cityIndex: 0,
					sampleIndex,
					azimuthSampleCount: sampleCount,
					roadAlpha,
					attenuationRadians: attenuation,
				});
				const expected = scanSelectAlphaLinear(links, cityLinkRanges, 0, azimuth, roadAlpha, attenuation);
				expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-5);
			}
		}
		// At the exact equal azimuth (sample 0 -> azimuth 0) the bracketing links are
		// the two equal-azimuth entries, so alpha = min(0.9, 0.1) = 0.1.
		const atEqual = selectConeAlphaRadians({
			links,
			cityLinkRanges,
			cityIndex: 0,
			sampleIndex: 0,
			azimuthSampleCount: 8,
			roadAlpha,
			attenuationRadians: attenuation,
		});
		expect(atEqual).toBeCloseTo(0.1, 5);
	});

	it('matches the scan oracle on randomized multi-city fixtures', () => {
		const rng = (() => {
			let seed = 1337;
			return () => {
				seed = (seed * 1103515245 + 12345) & 0x7fffffff;
				return seed / 0x7fffffff;
			};
		})();
		for (let iteration = 0; iteration < 12; iteration += 1) {
			const azimuthsByCity = Array.from({ length: 7 }, () => randomAzimuths(Math.floor(rng() * 8), rng));
			const alphaByLink = Array.from({ length: azimuthsByCity.reduce((sum, city) => sum + city.length, 0) }, () => rng() * Math.PI / 2);
			const { links, cityLinkRanges } = buildFixture(azimuthsByCity, alphaByLink);
			const roadAlpha = rng() * Math.PI / 3;
			const attenuation = rng() * Math.PI / 6 + Math.PI / 24;

			for (const sampleCount of [8, 13, 360]) {
				for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
					for (let city = 0; city < azimuthsByCity.length; city += 1) {
						const azimuth = sampleIndex * TWO_PI / sampleCount;
						const actual = selectConeAlphaRadians({
							links,
							cityLinkRanges,
							cityIndex: city,
							sampleIndex,
							azimuthSampleCount: sampleCount,
							roadAlpha,
							attenuationRadians: attenuation,
						});
						const expected = scanSelectAlphaLinear(links, cityLinkRanges, city, azimuth, roadAlpha, attenuation);
						expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-5);
					}
				}
			}
		}
	});
});
