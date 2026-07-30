import { UNUSED_INDEX, type AnnualEdgeConeSamples, type DynamicTownLinkLookupTables, type DynamicTownPrecompute } from './types';

const TWO_PI = Math.PI * 2;

function positiveMod(value: number, modulus: number): number {
	const remainder = value % modulus;
	return remainder < 0 ? remainder + modulus : remainder;
}

function computeLinkLookupTables(
	cityLinkRanges: Uint32Array,
	terrestrialLinks: Float32Array,
	azimuthSampleCount: number,
): DynamicTownLinkLookupTables {
	if (!Number.isSafeInteger(azimuthSampleCount) || azimuthSampleCount < 3) {
		throw new RangeError('azimuthSampleCount must be a safe integer greater than or equal to 3');
	}

	const cityCount = Math.floor(cityLinkRanges.length / 2);
	const cityPrevLinkIndexBySample = new Uint32Array(cityCount * azimuthSampleCount).fill(UNUSED_INDEX);
	const cityNextLinkIndexBySample = new Uint32Array(cityCount * azimuthSampleCount).fill(UNUSED_INDEX);

	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const linkOffset = cityLinkRanges[cityIndex * 2] ?? 0;
		const linkCount = cityLinkRanges[cityIndex * 2 + 1] ?? 0;
		if (linkCount === 0) continue;
		for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
			const azimuthRadians = Math.fround((sampleIndex * TWO_PI) / azimuthSampleCount);
			let previousLinkIndex = UNUSED_INDEX;
			let nextLinkIndex = UNUSED_INDEX;
			let previousDistance = TWO_PI;
			let nextDistance = TWO_PI;

			for (let localLinkIndex = 0; localLinkIndex < linkCount; localLinkIndex += 1) {
				const absoluteLinkIndex = linkOffset + localLinkIndex;
				const linkAzimuthRadians = terrestrialLinks[absoluteLinkIndex * 2] ?? 0;
				const backwardDistance = positiveMod(azimuthRadians - linkAzimuthRadians, TWO_PI);
				if (backwardDistance < previousDistance) {
					previousDistance = backwardDistance;
					previousLinkIndex = absoluteLinkIndex;
				}

				const forwardDistance = positiveMod(linkAzimuthRadians - azimuthRadians, TWO_PI);
				if (forwardDistance < nextDistance) {
					nextDistance = forwardDistance;
					nextLinkIndex = absoluteLinkIndex;
				}
			}

			const sampleOffset = cityIndex * azimuthSampleCount + sampleIndex;
			cityPrevLinkIndexBySample[sampleOffset] = previousLinkIndex;
			cityNextLinkIndexBySample[sampleOffset] = nextLinkIndex;
		}
	}

	return {
		cityPrevLinkIndexBySample,
		cityNextLinkIndexBySample,
	};
}

/** Builds per-sample prev/next link indices for a city's link ring. */
export function computeDynamicTownLinkLookupTables(
	dynamicTown: Pick<DynamicTownPrecompute, 'cityLinkRanges' | 'terrestrialLinks'>,
	azimuthSampleCount: number,
): DynamicTownLinkLookupTables {
	return computeLinkLookupTables(
		dynamicTown.cityLinkRanges,
		dynamicTown.terrestrialLinks,
		azimuthSampleCount,
	);
}

/** Builds per-sample prev/next link indices from annual cone edge samples. */
export function computeAnnualEdgeConeLookupTables(
	annualConeSamples: AnnualEdgeConeSamples,
	azimuthSampleCount: number,
): DynamicTownLinkLookupTables {
	const cityLinkRanges = new Uint32Array(annualConeSamples.cityEdgeOffsets.length * 2);
	for (let cityIndex = 0; cityIndex < annualConeSamples.cityEdgeOffsets.length; cityIndex += 1) {
		cityLinkRanges[cityIndex * 2] = annualConeSamples.cityEdgeOffsets[cityIndex] ?? 0;
		cityLinkRanges[cityIndex * 2 + 1] = annualConeSamples.cityEdgeCounts[cityIndex] ?? 0;
	}
	const terrestrialLinks = new Float32Array(annualConeSamples.edgeAzimuthRadians.length * 2);
	for (let linkIndex = 0; linkIndex < annualConeSamples.edgeAzimuthRadians.length; linkIndex += 1) {
		terrestrialLinks[linkIndex * 2] = annualConeSamples.edgeAzimuthRadians[linkIndex] ?? 0;
		terrestrialLinks[linkIndex * 2 + 1] = annualConeSamples.edgeAlphaRadians[linkIndex] ?? 0;
	}
	return computeLinkLookupTables(
		cityLinkRanges,
		terrestrialLinks,
		azimuthSampleCount,
	);
}
