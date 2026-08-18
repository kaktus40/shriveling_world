import type { AnnualEdgeConeSamples } from './types';
import { buildCityLinkRanges } from './origin-link-buffers';

const TWO_PI = Math.PI * 2;
export const TWO_PI_F32 = Math.fround(TWO_PI);
export const EPSILON_F32 = Math.fround(1e-6);

/** Per-city link buffers in edge order (NOT sorted, equal azimuths allowed).
 *  The raw-cones `select_cone_alpha` kernel performs a linear scan with a
 *  min-alpha tie-break, so no pre-sort or dedup is required. */
export interface ConeLinks {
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

/** Packs annual cone edge samples into per-city link buffers in edge order
 *  (non-sorted, non-deduped — selection handles min-alpha ties). */
export function buildAnnualConeLinks(
	annualConeSamples: AnnualEdgeConeSamples,
	fallbackAlpha: number,
): ConeLinks {
	const linkCount = annualConeSamples.edgeAzimuthRadians.length;
	const terrestrialLinks = new Float32Array(linkCount * 2);
	for (let linkIndex = 0; linkIndex < linkCount; linkIndex += 1) {
		terrestrialLinks[linkIndex * 2] = annualConeSamples.edgeAzimuthRadians[linkIndex] ?? 0;
		terrestrialLinks[linkIndex * 2 + 1] = annualConeSamples.edgeAlphaRadians[linkIndex] ?? fallbackAlpha;
	}
	const cityLinkRanges = buildCityLinkRanges(annualConeSamples.cityEdgeOffsets, annualConeSamples.cityEdgeCounts);
	return { terrestrialLinks, cityLinkRanges };
}

/** Wraps already-built per-edge links (legacy DynamicTownPrecompute path) without sorting. */
export function buildConeLinksFromPrecomputed(
	terrestrialLinks: Float32Array,
	cityLinkRanges: Uint32Array,
): ConeLinks {
	return { terrestrialLinks, cityLinkRanges };
}

export interface SelectConeAlphaRadiansOptions {
	readonly links: Float32Array;
	readonly cityLinkRanges: Uint32Array;
	readonly cityIndex: number;
	readonly sampleIndex: number;
	readonly azimuthSampleCount: number;
	readonly roadAlpha: number;
	readonly attenuationRadians: number;
}

/**
 * Pure-f32 CPU mirror of the raw-cones `select_cone_alpha` kernel:
 * a linear scan over each city's (non-sorted) link slice with a min-alpha
 * tie-break on equal azimuths, then smoothstep interpolation between the
 * previous and next link alphas (see kernels/raw-cones/*).
 */
export function selectConeAlphaRadians(options: SelectConeAlphaRadiansOptions): number {
	const { links, cityLinkRanges, cityIndex, sampleIndex, azimuthSampleCount, roadAlpha, attenuationRadians } = options;
	const rangeBase = cityIndex * 2;
	const linkOffset = cityLinkRanges[rangeBase] ?? 0;
	const linkCount = cityLinkRanges[rangeBase + 1] ?? 0;
	if (linkCount === 0) {
		return roadAlpha;
	}

	const azimuthRadians = sampleAzimuthRadiansF32(sampleIndex, azimuthSampleCount);

	let infAzimuth = Math.fround(azimuthRadians - TWO_PI_F32);
	let infAlpha = roadAlpha;
	let supAzimuth = Math.fround(azimuthRadians + TWO_PI_F32);
	let supAlpha = roadAlpha;
	let deltaInf = TWO_PI_F32;
	let deltaSup = TWO_PI_F32;

	for (let local = 0; local < linkCount; local += 1) {
		const linkIndex = linkOffset + local;
		const linkAzimuth = links[linkIndex * 2] ?? 0;
		const linkAlpha = links[linkIndex * 2 + 1] ?? 0;

		const distBehind = positiveModF32(azimuthRadians - linkAzimuth, TWO_PI_F32);
		if (distBehind < deltaInf) {
			deltaInf = distBehind;
			infAzimuth = Math.fround(azimuthRadians - distBehind);
			infAlpha = linkAlpha;
		} else if (distBehind === deltaInf) {
			infAlpha = Math.min(infAlpha, linkAlpha);
		}

		const distAhead = positiveModF32(linkAzimuth - azimuthRadians, TWO_PI_F32);
		if (distAhead < deltaSup) {
			deltaSup = distAhead;
			supAzimuth = Math.fround(azimuthRadians + distAhead);
			supAlpha = linkAlpha;
		} else if (distAhead === deltaSup) {
			supAlpha = Math.min(supAlpha, linkAlpha);
		}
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