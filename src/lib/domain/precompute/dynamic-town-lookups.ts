import type { AnnualEdgeConeSamples } from './types';
import { buildCityLinkRanges } from './origin-link-buffers';

const TWO_PI = Math.PI * 2;
export const TWO_PI_F32 = Math.fround(TWO_PI);
export const EPSILON_F32 = Math.fround(1e-6);

/** Per-city link buffers sorted by azimuth, matching the raw-cones GPU contract. */
export interface SortedCityLinks {
	readonly terrestrialLinks: Float32Array;
	readonly cityLinkRanges: Uint32Array;
}

export function positiveModF32(value: number, modulus: number): number {
	let r = Math.fround(value % modulus);
	if (r < 0) {
		r = Math.fround(r + modulus);
	}
	return r;
}

export function smoothstep01F32(value: number): number {
	return Math.fround(Math.fround(Math.fround(value * value) * Math.fround(3.0 - 2.0 * value)));
}

export function sampleAzimuthRadiansF32(sampleIndex: number, azimuthSampleCount: number): number {
	return Math.fround(Math.fround(Math.fround(sampleIndex) * TWO_PI_F32) / Math.fround(azimuthSampleCount));
}

/** Sorts each city's link slice by azimuth (stable) and deduplicates equal azimuths in a fresh copy. */
export function sortCityLinksByAzimuth(
	terrestrialLinks: Float32Array,
	cityLinkRanges: Uint32Array,
): SortedCityLinks {
	const cityCount = Math.floor(cityLinkRanges.length / 2);
	const slices: Float32Array[] = new Array<Float32Array>(cityCount);
	let totalLinkCount = 0;

	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const offset = cityLinkRanges[cityIndex * 2] ?? 0;
		const count = cityLinkRanges[cityIndex * 2 + 1] ?? 0;
		const slice = new Float32Array(count * 2);
		for (let local = 0; local < count; local += 1) {
			slice[local * 2] = terrestrialLinks[(offset + local) * 2] ?? 0;
			slice[local * 2 + 1] = terrestrialLinks[(offset + local) * 2 + 1] ?? 0;
		}

		if (count > 1) {
			const localIndexes = new Uint32Array(count);
			for (let local = 0; local < count; local += 1) {
				localIndexes[local] = local;
			}
			localIndexes.sort((left, right) => {
				const leftAzimuth = slice[left * 2] ?? 0;
				const rightAzimuth = slice[right * 2] ?? 0;
				return leftAzimuth - rightAzimuth;
			});

			const ordered = new Float32Array(count * 2);
			for (let position = 0; position < count; position += 1) {
				const local = localIndexes[position] ?? 0;
				ordered[position * 2] = slice[local * 2] ?? 0;
				ordered[position * 2 + 1] = slice[local * 2 + 1] ?? 0;
			}
			slice.set(ordered);
		}

		const deduplicatedCount = compactEqualAzimuths(slice, count);
		totalLinkCount += deduplicatedCount;
		slices[cityIndex] = deduplicatedCount === count ? slice : slice.subarray(0, deduplicatedCount * 2);
	}

	const sortedLinks = new Float32Array(totalLinkCount * 2);
	const sortedRanges = new Uint32Array(cityCount * 2);
	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const slice = slices[cityIndex] ?? new Float32Array(0);
		const count = Math.floor(slice.length / 2);
		sortedRanges[cityIndex * 2] = cursor;
		sortedRanges[cityIndex * 2 + 1] = count;
		sortedLinks.set(slice, cursor * 2);
		cursor += count;
	}

	return { terrestrialLinks: sortedLinks, cityLinkRanges: sortedRanges };
}

/**
 * Compacts an azimuth-sorted slice in place: equal azimuths keep a single link
 * with the minimum alpha (fastest transport speed). Returns the kept link count.
 */
function compactEqualAzimuths(links: Float32Array, count: number): number {
	let keptCount = 0;
	let cursor = 0;
	while (cursor < count) {
		const azimuth = links[cursor * 2] ?? 0;
		let minAlpha = links[cursor * 2 + 1] ?? 0;
		cursor += 1;
		while (cursor < count && (links[cursor * 2] ?? 0) === azimuth) {
			minAlpha = Math.min(minAlpha, links[cursor * 2 + 1] ?? 0);
			cursor += 1;
		}
		links[keptCount * 2] = azimuth;
		links[keptCount * 2 + 1] = minAlpha;
		keptCount += 1;
	}
	return keptCount;
}

/** Packs annual cone edge samples into per-city sorted link buffers. */
export function buildAnnualSortedConeLinks(
	annualConeSamples: AnnualEdgeConeSamples,
	fallbackAlpha: number,
): SortedCityLinks {
	const linkCount = annualConeSamples.edgeAzimuthRadians.length;
	const terrestrialLinks = new Float32Array(linkCount * 2);
	for (let linkIndex = 0; linkIndex < linkCount; linkIndex += 1) {
		terrestrialLinks[linkIndex * 2] = annualConeSamples.edgeAzimuthRadians[linkIndex] ?? 0;
		terrestrialLinks[linkIndex * 2 + 1] = annualConeSamples.edgeAlphaRadians[linkIndex] ?? fallbackAlpha;
	}
	const cityLinkRanges = buildCityLinkRanges(annualConeSamples.cityEdgeOffsets, annualConeSamples.cityEdgeCounts);
	return sortCityLinksByAzimuth(terrestrialLinks, cityLinkRanges);
}

export interface SelectConeAlphaRadiansOptions {
	readonly sortedLinks: Float32Array;
	readonly cityLinkRanges: Uint32Array;
	readonly cityIndex: number;
	readonly sampleIndex: number;
	readonly azimuthSampleCount: number;
	readonly roadAlpha: number;
	readonly attenuationRadians: number;
}

/**
 * Pure-f32 CPU mirror of the raw-cones `select_cone_alpha` kernel:
 * binary search over each city's sorted link slice then smoothstep interpolation
 * between the previous and next link alphas (see kernels/raw-cones/*).
 */
export function selectConeAlphaRadians(options: SelectConeAlphaRadiansOptions): number {
	const { sortedLinks, cityLinkRanges, cityIndex, sampleIndex, azimuthSampleCount, roadAlpha, attenuationRadians } = options;
	const rangeBase = cityIndex * 2;
	const linkOffset = cityLinkRanges[rangeBase] ?? 0;
	const linkCount = cityLinkRanges[rangeBase + 1] ?? 0;
	if (linkCount === 0) {
		return roadAlpha;
	}

	const azimuthRadians = sampleAzimuthRadiansF32(sampleIndex, azimuthSampleCount);
	const endIndex = linkOffset + linkCount;
	let lowerIndex = linkOffset;
	let upperIndex = endIndex;
	while (lowerIndex < upperIndex) {
		const middleIndex = (lowerIndex + upperIndex) >>> 1;
		if ((sortedLinks[middleIndex * 2] ?? 0) < azimuthRadians) {
			lowerIndex = middleIndex + 1;
		} else {
			upperIndex = middleIndex;
		}
	}

	let nextLinkIndex = lowerIndex < endIndex ? lowerIndex : linkOffset;
	let prevLinkIndex = lowerIndex > linkOffset ? lowerIndex - 1 : endIndex - 1;
	if ((sortedLinks[nextLinkIndex * 2] ?? 0) === azimuthRadians) {
		prevLinkIndex = nextLinkIndex;
	} else {
		while (
			prevLinkIndex > linkOffset
			&& (sortedLinks[prevLinkIndex * 2] ?? 0) === (sortedLinks[(prevLinkIndex - 1) * 2] ?? 0)
		) {
			prevLinkIndex -= 1;
		}
	}

	const prevAzimuth = sortedLinks[prevLinkIndex * 2] ?? 0;
	const prevAlpha = sortedLinks[prevLinkIndex * 2 + 1] ?? 0;
	const nextAzimuth = sortedLinks[nextLinkIndex * 2] ?? 0;
	const nextAlpha = sortedLinks[nextLinkIndex * 2 + 1] ?? 0;

	let infAzimuth = Math.fround(azimuthRadians - TWO_PI_F32);
	let infAlpha = prevAlpha;
	let supAzimuth = Math.fround(azimuthRadians + TWO_PI_F32);
	let supAlpha = nextAlpha;
	let deltaInf = TWO_PI_F32;
	let deltaSup = TWO_PI_F32;

	const prevDistance = positiveModF32(azimuthRadians - prevAzimuth, TWO_PI_F32);
	if (prevDistance < deltaInf) {
		deltaInf = prevDistance;
		infAzimuth = Math.fround(azimuthRadians - prevDistance);
		infAlpha = prevAlpha;
	}
	const nextDistance = positiveModF32(nextAzimuth - azimuthRadians, TWO_PI_F32);
	if (nextDistance < deltaSup) {
		deltaSup = nextDistance;
		supAzimuth = Math.fround(azimuthRadians + nextDistance);
		supAlpha = nextAlpha;
	}
	if (deltaInf > attenuationRadians) {
		infAzimuth = Math.fround(azimuthRadians - attenuationRadians);
		infAlpha = roadAlpha;
	}
	if (deltaSup > attenuationRadians) {
		supAzimuth = Math.fround(azimuthRadians + attenuationRadians);
		supAlpha = roadAlpha;
	}

	const denominator = Math.max(Math.fround(supAzimuth - infAzimuth), EPSILON_F32);
	const tau = Math.fround(Math.fround(azimuthRadians - infAzimuth) / denominator);
	const clamped = Math.min(Math.max(tau, 0), 1);
	return Math.fround(infAlpha + Math.fround(smoothstep01F32(clamped) * Math.fround(supAlpha - infAlpha)));
}