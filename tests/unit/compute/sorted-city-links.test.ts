import { describe, expect, it } from 'vitest';
import {
	selectConeAlphaRadians,
	sortCityLinksByAzimuth,
} from '$lib/domain/precompute';

const TWO_PI = Math.PI * 2;

function positiveMod(value: number, modulus: number): number {
	const remainder = value % modulus;
	return remainder < 0 ? remainder + modulus : remainder;
}

/** Oracle reproducing the pre-B4 scan semantics (per-link alphas, circular wrap). */
function scanSelectAlpha(
	terrestrialLinks: Float32Array,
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

	let prevLinkIndex = -1;
	let nextLinkIndex = -1;
	let prevDistance = TWO_PI;
	let nextDistance = TWO_PI;
	for (let local = 0; local < linkCount; local += 1) {
		const linkIndex = linkOffset + local;
		const linkAzimuth = terrestrialLinks[linkIndex * 2] ?? 0;
		const backwardDistance = positiveMod(azimuthRadians - linkAzimuth, TWO_PI);
		if (backwardDistance < prevDistance) {
			prevDistance = backwardDistance;
			prevLinkIndex = linkIndex;
		}
		const forwardDistance = positiveMod(linkAzimuth - azimuthRadians, TWO_PI);
		if (forwardDistance < nextDistance) {
			nextDistance = forwardDistance;
			nextLinkIndex = linkIndex;
		}
	}
	if (prevLinkIndex < 0 || nextLinkIndex < 0) {
		return roadAlpha;
	}

	const prevAzimuth = terrestrialLinks[prevLinkIndex * 2] ?? 0;
	const prevAlpha = terrestrialLinks[prevLinkIndex * 2 + 1] ?? 0;
	const nextAzimuth = terrestrialLinks[nextLinkIndex * 2] ?? 0;
	const nextAlpha = terrestrialLinks[nextLinkIndex * 2 + 1] ?? 0;

	let infAzimuth = azimuthRadians - TWO_PI;
	let infAlpha = prevAlpha;
	let supAzimuth = azimuthRadians + TWO_PI;
	let supAlpha = nextAlpha;
	let deltaInf = TWO_PI;
	let deltaSup = TWO_PI;

	const prevDelta = positiveMod(azimuthRadians - prevAzimuth, TWO_PI);
	if (prevDelta < deltaInf) {
		deltaInf = prevDelta;
		infAzimuth = azimuthRadians - prevDelta;
		infAlpha = prevAlpha;
	}
	const nextDelta = positiveMod(nextAzimuth - azimuthRadians, TWO_PI);
	if (nextDelta < deltaSup) {
		deltaSup = nextDelta;
		supAzimuth = azimuthRadians + nextDelta;
		supAlpha = nextAlpha;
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
	return infAlpha + t * t * (3 - 2 * t) * (supAlpha - infAlpha);
}

function randomAzimuths(count: number, rng: () => number): number[] {
	return Array.from({ length: count }, () => rng() * TWO_PI);
}

function buildFixture(azimuthsByCity: readonly (readonly number[])[], alphaByLink: number[]): {
	terrestrialLinks: Float32Array;
	cityLinkRanges: Uint32Array;
} {
	const totalLinks = azimuthsByCity.reduce((sum, city) => sum + city.length, 0);
	const terrestrialLinks = new Float32Array(totalLinks * 2);
	const cityLinkRanges = new Uint32Array(azimuthsByCity.length * 2);
	let cursor = 0;
	let linkCursor = 0;
	for (let city = 0; city < azimuthsByCity.length; city += 1) {
		cityLinkRanges[city * 2] = cursor;
		cityLinkRanges[city * 2 + 1] = azimuthsByCity[city].length;
		for (const azimuth of azimuthsByCity[city]) {
			terrestrialLinks[cursor * 2] = Math.fround(azimuth);
			terrestrialLinks[cursor * 2 + 1] = alphaByLink[linkCursor] ?? 0;
			linkCursor += 1;
			cursor += 1;
		}
	}
	return { terrestrialLinks, cityLinkRanges };
}

describe('selectConeAlphaRadians (sorted links + binary search)', () => {
	it('matches the scan semantics on handcrafted edge cases', () => {
		const azimuthsByCity: (readonly number[])[] = [
			[0, Math.PI / 2, Math.PI],
			[1.0],
			[Math.PI * 1.5, Math.PI * 1.2, 0.1],
		];
		const { terrestrialLinks, cityLinkRanges } = buildFixture(azimuthsByCity, [0.2, 0.5, 0.9, 0.4, 0.3, 0.8, 0.1]);
		const sorted = sortCityLinksByAzimuth(terrestrialLinks, cityLinkRanges);
		const roadAlpha = 0.7;
		const attenuation = Math.PI / 12;

		for (let sampleCount = 4; sampleCount <= 360; sampleCount *= 2) {
			for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
				for (let city = 0; city < azimuthsByCity.length; city += 1) {
					const azimuth = sampleIndex * TWO_PI / sampleCount;
					const actual = selectConeAlphaRadians({
						sortedLinks: sorted.terrestrialLinks,
						cityLinkRanges: sorted.cityLinkRanges,
						cityIndex: city,
						sampleIndex,
						azimuthSampleCount: sampleCount,
						roadAlpha,
						attenuationRadians: attenuation,
					});
					const expected = scanSelectAlpha(terrestrialLinks, cityLinkRanges, city, azimuth, roadAlpha, attenuation);
					expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-5);
				}
			}
		}
	});

	it('returns road_alpha for a city with no links', () => {
		const { terrestrialLinks, cityLinkRanges } = buildFixture([[1.0], []], [0.4]);
		const sorted = sortCityLinksByAzimuth(terrestrialLinks, cityLinkRanges);
		const actual = selectConeAlphaRadians({
			sortedLinks: sorted.terrestrialLinks,
			cityLinkRanges: sorted.cityLinkRanges,
			cityIndex: 1,
			sampleIndex: 0,
			azimuthSampleCount: 8,
			roadAlpha: 0.7,
			attenuationRadians: Math.PI / 12,
		});
		expect(actual).toBe(0.7);
	});

	it('deduplicates equal azimuths keeping the minimum alpha (fastest speed)', () => {
		const { terrestrialLinks, cityLinkRanges } = buildFixture([[1.0, 1.0, 2.0]], [0.9, 0.1, 0.5]);
		const sorted = sortCityLinksByAzimuth(terrestrialLinks, cityLinkRanges);
		expect(sorted.cityLinkRanges[0]).toBe(0);
		expect(sorted.cityLinkRanges[1]).toBe(2);
		expect(sorted.terrestrialLinks[0]).toBe(1.0);
		expect(sorted.terrestrialLinks[1]).toBe(Math.fround(0.1));
		expect(sorted.terrestrialLinks[2]).toBe(2.0);
		expect(sorted.terrestrialLinks[3]).toBe(0.5);
		for (let sampleCount = 4; sampleCount <= 360; sampleCount *= 2) {
			for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
				const azimuth = sampleIndex * TWO_PI / sampleCount;
				const actual = selectConeAlphaRadians({
					sortedLinks: sorted.terrestrialLinks,
					cityLinkRanges: sorted.cityLinkRanges,
					cityIndex: 0,
					sampleIndex,
					azimuthSampleCount: sampleCount,
					roadAlpha: 0.7,
					attenuationRadians: Math.PI / 12,
				});
				const expected = scanSelectAlpha(sorted.terrestrialLinks, sorted.cityLinkRanges, 0, azimuth, 0.7, Math.PI / 12);
				expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-5);
			}
		}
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
			const { terrestrialLinks, cityLinkRanges } = buildFixture(azimuthsByCity, alphaByLink);
			const sorted = sortCityLinksByAzimuth(terrestrialLinks, cityLinkRanges);
			const roadAlpha = rng() * Math.PI / 3;
			const attenuation = rng() * Math.PI / 6 + Math.PI / 24;

			for (const sampleCount of [8, 13, 360]) {
				for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
					for (let city = 0; city < azimuthsByCity.length; city += 1) {
						const azimuth = sampleIndex * TWO_PI / sampleCount;
						const actual = selectConeAlphaRadians({
							sortedLinks: sorted.terrestrialLinks,
							cityLinkRanges: sorted.cityLinkRanges,
							cityIndex: city,
							sampleIndex,
							azimuthSampleCount: sampleCount,
							roadAlpha,
							attenuationRadians: attenuation,
						});
						const expected = scanSelectAlpha(sorted.terrestrialLinks, sorted.cityLinkRanges, city, azimuth, roadAlpha, attenuation);
						expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-5);
					}
				}
			}
		}
	});
});