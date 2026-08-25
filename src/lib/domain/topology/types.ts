/** Options used by the static town precompute. */
export interface StaticTownPrecomputeOptions {
	readonly sectorCount: number;
	readonly neighborLimit: number;
}

/** Static town invariants reused by later stages. */
export interface StaticTownPrecompute {
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly sectorCount: number;
	readonly neighborLimit: number;
	readonly cityNed2EcefMatrices: Float32Array;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	/** Dataset-fixed cone length in meters, derived from the preparation distances. */
	readonly coneLengthMeters: number;
	/** Pairwise table (azimuthBits + distanceRadians) computed once per dataset. Transient: consumed by curve/alpha atlases. */
	readonly pairwiseTable?: import('$lib/compute/backends/pairwise-table-runtime').PairwiseTablePayload;
	/** Dataset-invariant curve geometry for air/sea edges (distance + Bezier controls). */
	readonly curveInvariantAtlas?: import('./curve-invariants/curve-invariant-atlas').CurveInvariantAtlas;
	/** Indicates whether the WebGL2 selection fell back to CPU (GPU produced 0 candidates). */
	readonly fallbackUsed?: boolean;
}

/** Annual dynamic-town dictionary keyed by year. */
export type AnnualDynamicTownPrecompute = ReadonlyMap<number, DynamicTownPrecompute>;

/** Annual cone cache entry ready for GPU upload. */
export interface AnnualConeCacheEntry {
	readonly rawConeRimEcef: Float32Array;
}

/** Annual cone cache keyed by year. */
export type AnnualConeCache = ReadonlyMap<number, AnnualConeCacheEntry>;

/** Annual curve cache entry ready for GPU upload. */
export interface AnnualCurveCacheEntry {
	readonly curveControlPointsEcef: Float32Array;
	readonly speedRatio?: Float32Array;
}

/** Annual curve cache keyed by year. */
export type AnnualCurveCache = ReadonlyMap<number, AnnualCurveCacheEntry>;

/** Dynamic town values reused by year-based replay. */
export interface DynamicTownPrecompute {
	readonly datasetKey: string;
	readonly year: number;
	readonly roadAlpha: number;
	readonly terrestrialLinks: Float32Array;
	readonly cityLinkRanges: Uint32Array;
	readonly cityLinkOffsets?: Uint32Array;
	readonly cityLinkCounts?: Uint32Array;
}

/** Shared annual edge samples reused by curve and cone stages. */
export interface AnnualCurveSamples {
	readonly curveEdgePairs: Uint32Array;
	readonly curveTransportModeCodes: Uint32Array;
	readonly curveControlPointsEcef: Float32Array;
	readonly thetaRadians: Float32Array;
	readonly modelledSpeedKph: Float32Array;
	readonly speedRatio: Float32Array;
}

/** Shared annual edge samples compacted by origin city. */
export interface AnnualConeSamples {
	readonly cityEdgeOffsets: Uint32Array;
	readonly cityEdgeCounts: Uint32Array;
	readonly edgeDestinationCityIndexes: Uint32Array;
	readonly edgeTransportModeCodes: Uint32Array;
	readonly edgeAzimuthRadians: Float32Array;
	readonly edgeAlphaRadians: Float32Array;
}

/** Shared annual edge samples for curves and cones. */
export interface AnnualSamples {
	readonly curves: AnnualCurveSamples;
	readonly cones: AnnualConeSamples;
}

/** Projection pair used by final display stages. */
export interface ProjectionPair {
	readonly begin: number;
	readonly end: number;
	readonly percent: number;
}

/** Four-state restriction mode used by final cones. */
export type FinalConeRestrictionMode =
	| 'raw'
	| 'country-only'
	| 'cones-only'
	| 'country-and-cones';

/** Country geometry output ready for Babylon adapters. */
export interface FinalCountries {
	readonly projection: ProjectionPair;
	readonly extrusionHeightMeters: number;
	readonly countryVertexPositions: Float32Array;
	readonly countryTriangleIndices: Uint32Array;
	readonly countryUvCoordinates: Float32Array;
}

/** Curve geometry output ready for Babylon adapters. */
export interface FinalCurvesPrecompute {
	readonly datasetKey: string;
	readonly year: number;
	readonly projection: ProjectionPair;
	readonly curveVertexPositions: Float32Array;
	readonly curveControlPoints: Float32Array;
}

/** Scientific curve prerequisites for active transport-network edges in one year. */
export interface ScientificCurvePrecompute {
	readonly datasetKey: string;
	readonly year: number;
	readonly curveEdgePairs: Uint32Array;
	readonly curveTransportModeCodes: Uint32Array;
	readonly curveControlPointsEcef: Float32Array;
	readonly thetaRadians: Float32Array;
	readonly modelledSpeedKph: Float32Array;
	readonly speedRatio: Float32Array;
}

/** Cone geometry output ready for Babylon adapters. */
export interface FinalConesPrecompute {
	readonly datasetKey: string;
	readonly year: number;
	readonly projection: ProjectionPair;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly finalConeGeometry: Float32Array;
	readonly tMin: Float32Array;
	readonly finalConeUvs: Float32Array;
}

/** Country geometry input prepared by the earlier stages. */
export interface CountryGeometryInput {
	readonly countryVertexPositions: Float32Array;
	readonly countryTriangleIndices: Uint32Array;
	readonly countryUvCoordinates: Float32Array;
}

/** Curve geometry input prepared by the earlier stages. */
export interface CurveGeometryInput {
	readonly curveControlPoints: Float32Array;
	readonly curveVertexPositions: Float32Array;
}

/** Cone geometry input prepared by the earlier stages. */
export interface ConeGeometryInput {
	readonly tMin: Float32Array;
	readonly annualCiseledRim: Float32Array;
}

/// Constants ///

export const CITY_NED2ECEF_MATRIX_STRIDE = 16;
export const CITY_PAIR_INVARIANT_STRIDE = 4;

export interface RawConePrecomputeOptions {
	readonly azimuthSampleCount: number;
	readonly coneLengthMeters: number;
	readonly attenuationRadians?: number;
}

export interface ConeAlphaSampleBuffers {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly coneAlphaRadians: Float32Array;
}

export interface RawConePrecompute extends ConeAlphaSampleBuffers {
	readonly coneLengthMeters: number;
	readonly attenuationRadians?: number;
	readonly rawConeRimEcef: Float32Array;
}

export interface CityInvariantBuffers {
	readonly cityCount: number;
	readonly cityNed2EcefMatrices: Float32Array;
}

export interface OverlapCandidateBuffers {
	readonly neighborLimit: number;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
}

export interface ConeIntersectionStaticInput extends CityInvariantBuffers, OverlapCandidateBuffers {}

export interface ConeIntersectionReferencePrecompute {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly tCones: Float32Array;
	readonly coneIntersectionDistanceMeters?: Float32Array;
	readonly winningNeighborCityIndexes?: Uint32Array;
	readonly winningFaceIndexes?: Uint32Array;
	readonly testedFaceCounts?: Uint32Array;
}

export interface FinalConePrecompute {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly finalConeGeometryEcef: Float32Array;
	/** UV coordinates: cityCount * (azimuthSampleCount + 1) * 2 floats.
	 *  Per city: first pair is apex UV, then azimuthSampleCount rim UVs. */
	readonly finalConeUvs: Float32Array;
}

export interface SymmetricConeIntersectionPrecompute extends ConeIntersectionReferencePrecompute {
	readonly winningFaceVisitOrders: Uint32Array;
}

export interface AlphaAwareConeIntersectionOptions {
	readonly roadAlpha: number;
	readonly bilateralNeighborhoodFaceCount: number;
	readonly alphaEpsilonRadians?: number;
}

export interface AlphaAwareBlockPrunedConeIntersectionOptions extends AlphaAwareConeIntersectionOptions {
	readonly blockFaceCount: number;
	readonly pruningEnabled?: boolean;
}

export interface AlphaAwareConeIntersectionPrecompute extends SymmetricConeIntersectionPrecompute {
	readonly priorityFaceCounts: Uint32Array;
	readonly priorityFastFaceCounts: Uint32Array;
	readonly winningFacePriorityFlags: Uint8Array;
}

export interface AlphaAwareBlockPrunedConeIntersectionPrecompute extends AlphaAwareConeIntersectionPrecompute {
	readonly blockCounts: Uint32Array;
	readonly prunedBlockCounts: Uint32Array;
}
