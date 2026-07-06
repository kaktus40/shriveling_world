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
		stabilityLimit?: number;
		neighborLimit?: number;
	},
): ConeIntersectionOraclePrecompute {
	void strategy;
	void options;
	return computeConeIntersectionOracleCpu(buildConeIntersectionInput(staticTown), rawCones);
}
