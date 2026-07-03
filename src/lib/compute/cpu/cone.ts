import {
	computeConeIntersectionAlphaAwareBlockPrunedCpu,
	computeConeIntersectionAlphaAwareOrderCpu,
	computeConeIntersectionOracleCpu,
	computeConeIntersectionSymmetricOrderCpu,
	CITY_NED2ECEF_MATRIX_STRIDE,
	CITY_PAIR_INVARIANT_STRIDE,
	type AlphaAwareBlockPrunedConeIntersectionOptions,
	type AlphaAwareConeIntersectionOptions,
	type ConeIntersectionOraclePrecompute,
	type ConeIntersectionStaticInput,
	type DynamicTownPrecompute,
	type RawConePrecompute,
	type StaticTownPrecompute,
	type SymmetricConeIntersectionStaticInput,
} from '../../domain/precompute';

export type ComputeConeIntersectionStrategy =
	| 'oracle'
	| 'symmetric-order'
	| 'alpha-aware-order'
	| 'alpha-aware-block-pruned';

function buildConeIntersectionInput(staticTown: StaticTownPrecompute): ConeIntersectionStaticInput {
	const cityCount = staticTown.cityNed2EcefMatrices.length / CITY_NED2ECEF_MATRIX_STRIDE;
	return {
		cityCount,
		cityNed2EcefMatrices: staticTown.cityNed2EcefMatrices,
		neighborLimit: staticTown.overlapCandidates.length / cityCount,
		overlapCandidates: staticTown.overlapCandidates,
		overlapCandidateCounts: staticTown.overlapCandidateCounts,
	};
}

function buildSymmetricInput(staticTown: StaticTownPrecompute): SymmetricConeIntersectionStaticInput {
	const cityCount = staticTown.cityNed2EcefMatrices.length / CITY_NED2ECEF_MATRIX_STRIDE;
	return {
		cityCount,
		cityNed2EcefMatrices: staticTown.cityNed2EcefMatrices,
		neighborLimit: staticTown.overlapCandidates.length / cityCount,
		overlapCandidates: staticTown.overlapCandidates,
		overlapCandidateCounts: staticTown.overlapCandidateCounts,
		sectorCount: staticTown.cityPairSectorIndexes.length > 0
			? Math.round(staticTown.cityPairSectorIndexes.length / (cityCount * cityCount))
			: 0,
		cityPairInvariants: staticTown.cityPairInvariants,
		cityPairSectorIndexes: staticTown.cityPairSectorIndexes,
	};
}

export function runCpuConeIntersectionStage(
	staticTown: StaticTownPrecompute,
	rawCones: RawConePrecompute,
	dynamicTown: DynamicTownPrecompute,
	strategy: ComputeConeIntersectionStrategy,
	options?: {
		includeDebugMetadata?: boolean;
		alphaAware?: Partial<AlphaAwareConeIntersectionOptions> &
			Partial<Pick<AlphaAwareBlockPrunedConeIntersectionOptions, 'blockFaceCount' | 'pruningEnabled'>>;
	},
): ConeIntersectionOraclePrecompute {
	switch (strategy) {
		case 'oracle':
			return computeConeIntersectionOracleCpu(buildConeIntersectionInput(staticTown), rawCones, {
				includeDebugMetadata: options?.includeDebugMetadata,
			});
		case 'symmetric-order':
			return computeConeIntersectionSymmetricOrderCpu(buildSymmetricInput(staticTown), rawCones);
		case 'alpha-aware-order': {
			const alphaAwareOptions = resolveAlphaAwareConeIntersectionOptions(dynamicTown, rawCones, options);
			return computeConeIntersectionAlphaAwareOrderCpu(
				buildSymmetricInput(staticTown),
				rawCones,
				alphaAwareOptions,
			);
		}
		case 'alpha-aware-block-pruned': {
			const alphaAwareOptions = resolveAlphaAwareBlockPrunedConeIntersectionOptions(dynamicTown, rawCones, options);
			return computeConeIntersectionAlphaAwareBlockPrunedCpu(
				buildSymmetricInput(staticTown),
				rawCones,
				alphaAwareOptions,
			);
		}
		default:
			return computeConeIntersectionOracleCpu(buildConeIntersectionInput(staticTown), rawCones);
	}
}

function resolveAlphaAwareConeIntersectionOptions(
	dynamicTown: DynamicTownPrecompute,
	rawCones: RawConePrecompute,
	override?: {
		alphaAware?: Partial<AlphaAwareConeIntersectionOptions> &
			Partial<Pick<AlphaAwareBlockPrunedConeIntersectionOptions, 'blockFaceCount' | 'pruningEnabled'>>;
	},
): AlphaAwareConeIntersectionOptions {
	return {
		roadAlphaRadians: dynamicTown.roadAlphaRadians[0],
		bilateralNeighborhoodFaceCount:
			override?.alphaAware?.bilateralNeighborhoodFaceCount ?? Math.min(Math.max(rawCones.azimuthSampleCount, 1), 8),
		alphaEpsilonRadians: override?.alphaAware?.alphaEpsilonRadians,
	};
}

function resolveAlphaAwareBlockPrunedConeIntersectionOptions(
	dynamicTown: DynamicTownPrecompute,
	rawCones: RawConePrecompute,
	override?: {
		alphaAware?: Partial<AlphaAwareConeIntersectionOptions> &
			Partial<Pick<AlphaAwareBlockPrunedConeIntersectionOptions, 'blockFaceCount' | 'pruningEnabled'>>;
	},
): AlphaAwareBlockPrunedConeIntersectionOptions {
	return {
		...resolveAlphaAwareConeIntersectionOptions(dynamicTown, rawCones, override),
		blockFaceCount: override?.alphaAware?.blockFaceCount ?? Math.min(Math.max(rawCones.azimuthSampleCount, 1), 4),
		pruningEnabled: override?.alphaAware?.pruningEnabled,
	};
}
