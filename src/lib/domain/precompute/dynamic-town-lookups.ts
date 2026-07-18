import { UNUSED_INDEX, type DynamicTownLinkLookupTables, type DynamicTownPrecompute } from './types';

const TWO_PI = Math.PI * 2;

type DynamicTownLinkLookupSource = Pick<
	DynamicTownPrecompute,
	'cityLinkOffsets' | 'cityLinkCounts' | 'cityLinkAzimuthRadians'
>;

function positiveMod(value: number, modulus: number): number {
	const remainder = value % modulus;
	return remainder < 0 ? remainder + modulus : remainder;
}

/** Builds per-sample prev/next link indices for a city's link ring. */
export function computeDynamicTownLinkLookupTables(
	dynamicTown: DynamicTownLinkLookupSource,
	azimuthSampleCount: number,
): DynamicTownLinkLookupTables {
	if (!Number.isSafeInteger(azimuthSampleCount) || azimuthSampleCount < 3) {
		throw new RangeError('azimuthSampleCount must be a safe integer greater than or equal to 3');
	}

	const cityCount = dynamicTown.cityLinkCounts.length;
	const cityPrevLinkIndexBySample = new Uint32Array(cityCount * azimuthSampleCount).fill(UNUSED_INDEX);
	const cityNextLinkIndexBySample = new Uint32Array(cityCount * azimuthSampleCount).fill(UNUSED_INDEX);

	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const linkCount = dynamicTown.cityLinkCounts[cityIndex] ?? 0;
		if (linkCount === 0) continue;

		const linkOffset = dynamicTown.cityLinkOffsets[cityIndex] ?? 0;
		for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
			const azimuthRadians = Math.fround((sampleIndex * TWO_PI) / azimuthSampleCount);
			let previousLinkIndex = UNUSED_INDEX;
			let nextLinkIndex = UNUSED_INDEX;
			let previousDistance = TWO_PI;
			let nextDistance = TWO_PI;

			for (let localLinkIndex = 0; localLinkIndex < linkCount; localLinkIndex += 1) {
				const absoluteLinkIndex = linkOffset + localLinkIndex;
				const linkAzimuthRadians = dynamicTown.cityLinkAzimuthRadians[absoluteLinkIndex] ?? 0;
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
