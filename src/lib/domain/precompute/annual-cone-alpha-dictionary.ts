import type { PreparedDataset } from '../data';
import type { AnnualConeAlphaDictionary, AnnualConeAlphaDictionaryEntry, DynamicTownPrecompute, StaticTownPrecompute } from './types';
import { computeDynamicTownPrecomputeForYearCpu } from './cpu/dynamic-town-cpu';

export { type AnnualConeAlphaDictionary, type AnnualConeAlphaDictionaryEntry };

/** Build a single year's dictionary entry from a DynamicTownPrecompute.
 *
 *  This is a thin adapter: it entrelaces `cityLinkOffsets` + `cityLinkCounts` into
 *  a single `cityLinkRanges` array (stride 2: offset, count) and renames `cityLinks`
 *  to `terrestrialLinks`. The raw data is already produced by the dynamic-town stage.
 */
export function buildAnnualConeAlphaDictionaryEntry(
	dynamicTown: DynamicTownPrecompute,
): AnnualConeAlphaDictionaryEntry {
	const cityCount = dynamicTown.cityLinkOffsets.length;
	const cityLinkRanges = new Uint32Array(cityCount * 2);
	for (let i = 0; i < cityCount; i += 1) {
		cityLinkRanges[i * 2] = dynamicTown.cityLinkOffsets[i];
		cityLinkRanges[i * 2 + 1] = dynamicTown.cityLinkCounts[i];
	}
	return {
		roadAlpha: dynamicTown.roadAlpha,
		terrestrialLinks: dynamicTown.cityLinks,
		cityLinkRanges,
	};
}

/** Build the annual cone alpha dictionary for multiple years.
 *
 *  The dictionary is produced by T1 and consumed by T2 (tCones scalar)
 *  and T3 (final cone geometry).
 */
export function buildAnnualConeAlphaDictionary(
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
): AnnualConeAlphaDictionary {
	const dict: AnnualConeAlphaDictionary = new Map();
	for (const year of preparedDataset.yearValues) {
		const dynamicTown = computeDynamicTownPrecomputeForYearCpu(preparedDataset, staticTown, year);
		dict.set(year, buildAnnualConeAlphaDictionaryEntry(dynamicTown));
	}
	return dict;
}
