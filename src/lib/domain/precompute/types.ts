/** Options used by the static town precompute. */
export interface StaticTownPrecomputeOptions {
	readonly sectorCount: number;
	readonly neighborLimit: number;
}

/** Static town invariants reused by later stages. */
export interface StaticTownPrecompute {
	readonly datasetKey: string;
	readonly cityNed2EcefMatrices: Float32Array;
	readonly cityPairInvariants: Float32Array;
	readonly cityPairSectorIndexes: Uint32Array;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
}

/** Dynamic town values reused by year-based replay. */
export interface DynamicTownPrecompute {
	readonly datasetKey: string;
	readonly year: number;
	readonly roadAlphaRadians: Float32Array;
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
export interface FinalCountriesPrecompute {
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

/** Cone geometry output ready for Babylon adapters. */
export interface FinalConesPrecompute {
	readonly datasetKey: string;
	readonly year: number;
	readonly projection: ProjectionPair;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly finalConeGeometry: Float32Array;
	readonly tMin: Float32Array;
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
