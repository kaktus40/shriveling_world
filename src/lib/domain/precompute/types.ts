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
	readonly cityPairInvariants: Float32Array;
	readonly cityPairSectorIndexes: Uint32Array;
	readonly cityPairCurveControlsEcef: Float32Array;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
}

/** A single year entry in the annual cone alpha dictionary. */
export interface AnnualConeAlphaDictionaryEntry {
	/** Scalar road alpha for the year. */
	readonly roadAlpha: number;
	/** Compact vec2 buffer: interleaved (azimuthRadians, alphaRadians) pairs for all terrestrial transport edges. */
	readonly terrestrialLinks: Float32Array;
	/** Compact u32 buffer, stride 2 per city: (offset, count) into terrestrialLinks.
	 *  Designed for single-binding GPU access: in WGSL `array<vec2<u32>>`,
	 *  `cityLinkRanges[cityIndex].x = offset, .y = count`. */
	readonly cityLinkRanges: Uint32Array;
}

/** Annual cone alpha dictionary indexed by year. Produced by T1, consumed by T2 and T3. */
export type AnnualConeAlphaDictionary = Map<number, AnnualConeAlphaDictionaryEntry>;

/** Dynamic town values reused by year-based replay. */
export interface DynamicTownPrecompute {
	readonly datasetKey: string;
	readonly year: number;
	readonly roadAlpha: number;
	readonly citiesDict: Float32Array;
	/** Compact city link payload: interleaved (azimuthRadians, alphaRadians) pairs. */
	readonly cityLinks: Float32Array;
	readonly cityLinkOffsets: Uint32Array;
	readonly cityLinkCounts: Uint32Array;
	readonly cityLinkDestinationIndexes: Uint32Array;
	readonly cityLinkAzimuthRadians: Float32Array;
	readonly cityLinkAlphaRadians: Float32Array;
	readonly cityFastestTerrestrialAlphaRadians: Float32Array;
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
	readonly datasetKey: string;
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

/** Annual curve prerequisites cached for a given year. */
export interface FinalCurvesAnnualCacheEntry {
	readonly year: number;
	readonly curveControlPoints: Float32Array;
	readonly curveVertexPositions: Float32Array;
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
export const UNUSED_INDEX = 0xffffffff;

/// CPU Oracle Types ///

export type ConeShape = 'road' | 'fastest-terrestrial' | 'complex';

export interface RawConePrecomputeOptions {
	readonly shape: ConeShape;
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
	readonly shape: ConeShape;
	readonly coneLengthMeters: number;
	readonly attenuationRadians?: number;
	readonly rawConeRimEcef: Float32Array;
}

export interface CityInvariantBuffers {
	readonly cityCount: number;
	readonly cityNed2EcefMatrices: Float32Array;
}

export interface CityPairInvariantBuffers {
	readonly cityCount: number;
	readonly sectorCount: number;
	readonly cityPairInvariants: Float32Array;
	readonly cityPairSectorIndexes: Uint32Array;
}

export interface OverlapCandidateBuffers {
	readonly neighborLimit: number;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
}

export interface ConeIntersectionStaticInput extends CityInvariantBuffers, OverlapCandidateBuffers {}

export interface SymmetricConeIntersectionStaticInput
	extends ConeIntersectionStaticInput,
		CityPairInvariantBuffers {}

export interface ConeIntersectionOraclePrecompute {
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

export interface SymmetricConeIntersectionPrecompute extends ConeIntersectionOraclePrecompute {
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
