import {
	computeConeIntersectionOracleCpu,
	CITY_NED2ECEF_MATRIX_STRIDE,
	type ConeIntersectionOraclePrecompute,
	type ConeIntersectionStaticInput,
	type RawConePrecompute,
	type StaticTownPrecompute,
} from '../../domain/precompute';

export type ComputeConeIntersectionStrategy = 'oracle';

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

export function runCpuConeIntersectionStage(
	staticTown: StaticTownPrecompute,
	rawCones: RawConePrecompute,
	_dynamicTown: unknown,
	strategy: ComputeConeIntersectionStrategy,
	options?: {
		includeDebugMetadata?: boolean;
	},
): ConeIntersectionOraclePrecompute {
	return computeConeIntersectionOracleCpu(buildConeIntersectionInput(staticTown), rawCones, {
		includeDebugMetadata: options?.includeDebugMetadata,
	});
}
