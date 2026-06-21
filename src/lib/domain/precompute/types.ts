import type { DatasetDiagnostic } from '../data';
import type { CountryRenderPreGeometry } from '../geojson';

/** Number of float values used by one longitude/latitude pair. */
export const CITY_LON_LAT_STRIDE = 2;

/** Number of float values used by one column-major NED-to-ECEF matrix. */
export const CITY_NED2ECEF_MATRIX_STRIDE = 16;

/** Number of float values used by one ordered city-pair invariant record. */
export const CITY_PAIR_INVARIANT_STRIDE = 4;

/** Number of unsigned integer values used by one known curve edge pair. */
export const CURVE_EDGE_PAIR_STRIDE = 2;

/** Number of float values used by the four ECEF curve control points. */
export const CURVE_CONTROL_POINT_STRIDE = 16;

/** Sentinel used by unused slots in dense unsigned integer buffers. */
export const UNUSED_INDEX = 0xffffffff;

/**
 * Compact static city input shared by CPU and GPU precompute backends.
 *
 * Cities use the stable order produced by dataset preparation. Longitudes and
 * latitudes are expressed in radians.
 */
export interface StaticCityInput {
	/** Longitude/latitude pairs with stride {@link CITY_LON_LAT_STRIDE}. */
	cityLonLatRadians: Float32Array;
}

/** Complete static-town input consumed by the profile backends. */
export interface StaticTownInput extends StaticCityInput {
	/**
	 * Known curve edges with stride {@link CURVE_EDGE_PAIR_STRIDE}.
	 *
	 * The order is preserved in the curve control-point output. Multiple
	 * business edges may intentionally reference the same city pair.
	 */
	curveEdgePairs?: Uint32Array;
}

/** Object-oriented input accepted when constructing compact curve edge pairs. */
export interface KnownCurveEdge {
	/** Dense origin city index. */
	originCityIndex: number;
	/** Dense destination city index. */
	destinationCityIndex: number;
}

/** Options controlling ordered city-pair invariant computation. */
export interface CityPairPrecomputeOptions {
	/** Number of equal azimuth sectors covering `[0, 2 PI)`. */
	sectorCount?: number;
}

/** Options controlling the complete static-town CPU precompute. */
export interface StaticTownPrecomputeOptions extends CityPairPrecomputeOptions {
	/** Maximum number of overlap candidates retained for each city. */
	neighborLimit: number;
}

/** Invariants computed independently for every city. */
export interface CityInvariantBuffers {
	/** Number of cities represented by the buffers. */
	cityCount: number;
	/** Column-major NED-to-ECEF matrices with stride {@link CITY_NED2ECEF_MATRIX_STRIDE}. */
	cityNed2EcefMatrices: Float32Array;
}

/** Invariants computed for every ordered city pair. */
export interface CityPairInvariantBuffers {
	/** Number of cities used by the dense `N x N` pair indexing. */
	cityCount: number;
	/** Number of equal azimuth sectors used to classify ordered pairs. */
	sectorCount: number;
	/**
	 * Ordered-pair records with stride {@link CITY_PAIR_INVARIANT_STRIDE}.
	 *
	 * Each record is
	 * `[forwardAzimuthRadians, reverseAzimuthRadians, angularDistanceRadians, 0]`.
	 */
	cityPairInvariants: Float32Array;
	/** One sector index for every ordered pair. */
	cityPairSectorIndexes: Uint32Array;
}

/** Neighbor indexes retained for later cone-intersection calculations. */
export interface OverlapCandidateBuffers {
	/** Maximum number of dense candidate slots reserved for each city. */
	neighborLimit: number;
	/**
	 * Neighbor city indexes with dense layout
	 * `cityIndex * neighborLimit + candidateIndex`.
	 *
	 * Valid candidates are ordered by forward azimuth. Unused slots contain
	 * {@link UNUSED_INDEX}.
	 */
	overlapCandidates: Uint32Array;
	/** Number of valid candidates retained for each city. */
	overlapCandidateCounts: Uint32Array;
}

/** Static control-point buffers for curves associated with known edges. */
export interface CurveControlBuffers {
	/** Known origin/destination pairs with stride {@link CURVE_EDGE_PAIR_STRIDE}. */
	curveEdgePairs: Uint32Array;
	/**
	 * ECEF control points with stride {@link CURVE_CONTROL_POINT_STRIDE}.
	 *
	 * Each curve stores `[A, P, Q, B]` as four aligned `vec4<f32>` values in
	 * meters. The fourth component of every point is `1`.
	 */
	curveControlPointsEcef: Float32Array;
}

/** Supported vertical placements for render-ready curve geometry. */
export type CurvePosition = 'above' | 'below' | 'below-when-possible' | 'stick-to-cone';

/** Canonical final-cone restriction mode shared by CPU and GPU backends. */
export type FinalConeRestrictionMode =
	| 'raw'
	| 'country-only'
	| 'cones-only'
	| 'country-and-cones';

/** Number of float values used by one aligned curve geometry vertex. */
export const CURVE_GEOMETRY_VERTEX_STRIDE = 4;

/**
 * One prepared curve entry kept in stable prepared-edge order.
 *
 * The entry preserves the source edge identity so later dynamic curve packing
 * can keep the same order across CPU, WebGL2, and WebGPU.
 */
export interface PreparedCurve {
	/** Dense edge index in `PreparedDataset.edges`. */
	edgeIndex: number;
	/** Stable base-edge id used for diagnostics and source tracing. */
	edgeId: number;
	/** Dense origin city index. */
	originCityIndex: number;
	/** Dense destination city index. */
	destinationCityIndex: number;
	/** Dense transport-mode index in `PreparedDataset.modeIds`. */
	modeIndex: number;
	/** Great-circle angular distance between both cities, in radians. */
	thetaRadians: number;
}

/**
 * Static curve precompute shared by the curve geometry backends.
 *
 * The control-point buffer is reused from static-town precompute. Per-year
 * speed ratios are kept separately so that the geometry pass can remain a
 * pure sampling stage.
 */
export interface CurvePrecompute {
	/** Known curves in prepared edge order. */
	curves: PreparedCurve[];
	/** Known origin/destination pairs with stride {@link CURVE_EDGE_PAIR_STRIDE}. */
	curveEdgePairs: Uint32Array;
	/** Stable base-edge ids for every curve in prepared edge order. */
	curveEdgeIds: Uint32Array;
	/** Stable mode indexes for every curve in prepared edge order. */
	curveEdgeModeIndexes: Uint32Array;
	/**
	 * ECEF control points with stride {@link CURVE_CONTROL_POINT_STRIDE}.
	 *
	 * Each curve stores `[A, P, Q, B]` as four aligned `vec4<f32>` values in
	 * meters. The fourth component of every point is `1`.
	 */
	curveControlPointsEcef: Float32Array;
	/** Great-circle angular distance of every curve, in radians. */
	curveThetaRadians: Float32Array;
	/** Selected speed ratio `maxSpeed / curveSpeed` per year and per curve. */
	speedRatioByCurveByYear: Record<string, Float32Array>;
	/** Curve-precompute diagnostics. */
	diagnostics: DatasetDiagnostic[];
}

/** Dynamic parameters selecting one curve-geometry slice to sample. */
export interface CurveGeometryOptions {
	/** Year used to select the precomputed speed ratio. */
	year: number;
	/** Number of curve segments sampled per curve. The output stores `pointsPerCurve + 1` vertices. */
	pointsPerCurve: number;
	/** Desired curve placement. */
	curvePosition: CurvePosition;
	/** Optional vertical coefficient used by the historical curve model. */
	coefficient?: number;
}

/**
 * Packed curve-geometry input ready to be dispatched by a CPU or GPU backend.
 *
 * Curves with missing yearly speed ratios are filtered out before packing so
 * the geometry pass can remain a dense, branch-light sampling stage.
 */
export interface CurveGeometryInput extends CurveGeometryOptions {
	/** Number of visible curves packed into the dense buffers. */
	curveCount: number;
	/** Curve ids preserved for traceability and picking. */
	curveIds: Uint32Array;
	/** Packed control points for the visible curves only. */
	curveControlPointsEcef: Float32Array;
	/** Packed theta values for the visible curves only, in radians. */
	curveThetaRadians: Float32Array;
	/** Packed speed ratios `maxSpeed / curveSpeed` for the visible curves only. */
	curveSpeedRatio: Float32Array;
}

/**
 * Render-ready curve vertices produced by the final curve stage.
 *
 * The buffer is already in the display projection space selected by the
 * compute boundary, so the application shell can consume it directly.
 */
export interface CurveVertexBuffer {
	/** Number of visible curves represented by the buffer. */
	curveCount: number;
	/** Number of segments sampled for every curve. */
	pointsPerCurve: number;
	/**
	 * Curve vertices as aligned `vec4<f32>` values in display space.
	 *
	 * Layout is dense by curve then sample. The fourth component is always `1`.
	 */
	positions: Float32Array;
}

/** First CPU tranche of the static-town precompute contract. */
export interface StaticTownInvariantPrecompute extends CityInvariantBuffers, CityPairInvariantBuffers {}

/** Static-town precompute buffers currently produced by the CPU backend. */
export interface StaticTownPrecompute extends StaticTownInvariantPrecompute, OverlapCandidateBuffers, CurveControlBuffers {}

/**
 * Compact dynamic cone inputs computed for one year.
 *
 * Link lists use `offset + count` with an exclusive upper bound. One link is
 * retained per origin/destination pair and lists are sorted by azimuth.
 */
export interface DynamicTownPrecompute {
	/** Year represented by these buffers. */
	year: number;
	/** Alpha of the reference Road surface, in radians. */
	roadAlphaRadians: number;
	/** First link index for every city. */
	cityLinkOffsets: Uint32Array;
	/** Number of links for every city. */
	cityLinkCounts: Uint32Array;
	/** Destination city index for every compact link. */
	cityLinkDestinationIndexes: Uint32Array;
	/** Forward azimuth of every compact link, in radians. */
	cityLinkAzimuthRadians: Float32Array;
	/** Selected terrestrial alpha of every compact link, in radians. */
	cityLinkAlphaRadians: Float32Array;
	/** Minimum connected terrestrial alpha per city, bounded by Road alpha. */
	cityFastestTerrestrialAlphaRadians: Float32Array;
}

/** Dynamic cone inputs indexed by their decimal year. */
export type DynamicTownPrecomputeByYear = Record<string, DynamicTownPrecompute>;

/** Supported scientific variants for raw cone slope generation. */
export type ConeShape = 'road' | 'fastest-terrestrial' | 'complex';

/** Options controlling CPU/GPU-equivalent raw cone generation. */
export interface RawConePrecomputeOptions {
	/** Scientific cone variant to generate. */
	shape: ConeShape;
	/**
	 * Number of uniformly spaced azimuth samples covering `[0, 2 PI)`.
	 *
	 * The canonical ordering is local NED: sample index `0` points to the
	 * local north bearing in the horizontal plane, and increasing indexes
	 * rotate toward local east. The full ray direction still includes the
	 * alpha-dependent downward component of the cone.
	 */
	azimuthSampleCount: number;
	/** Maximum slant length of every raw cone ray, in meters. */
	coneLengthMeters: number;
	/**
	 * Maximum angular influence distance around a complex-cone link, in radians.
	 *
	 * Required only for the `complex` shape.
	 */
	attenuationRadians?: number;
}

/** Directional alpha samples shared by raw cone geometry backends. */
export interface ConeAlphaSampleBuffers {
	/** Number of represented cities. */
	cityCount: number;
	/** Number of uniformly spaced azimuth samples per city. */
	azimuthSampleCount: number;
	/** Selected alpha for each dense `[cityIndex, azimuthSampleIndex]` pair. */
	coneAlphaRadians: Float32Array;
}

/** Raw, non-intersected cone rims generated before cone/country clipping. */
export interface RawConePrecompute extends ConeAlphaSampleBuffers {
	/** Scientific cone variant represented by the buffers. */
	shape: ConeShape;
	/** Maximum slant length used for every ray, in meters. */
	coneLengthMeters: number;
	/** Optional angular attenuation used by complex cones, in radians. */
	attenuationRadians?: number;
	/**
	 * ECEF rim positions with one aligned `vec4<f32>` per city/azimuth sample.
	 *
	 * Layout is dense by city then azimuth. XYZ values are in meters and W is
	 * always `1`.
	 */
	rawConeRimEcef: Float32Array;
}

/**
 * Static inputs required by cone-intersection compute backends.
 *
 * The contract deliberately references existing shared buffers instead of
 * duplicating city summits or neighbor information.
 */
export interface ConeIntersectionStaticInput extends CityInvariantBuffers, OverlapCandidateBuffers {}

/** Static inputs additionally required by symmetric-ray ordered intersections. */
export interface SymmetricConeIntersectionStaticInput
	extends ConeIntersectionStaticInput,
		CityPairInvariantBuffers {}

/**
 * Exhaustive CPU reference output for cone/cone intersections.
 *
 * Every dense output uses `[cityIndex, azimuthSampleIndex]` ordering. Debug
 * indexes and face counts are retained because this implementation is the
 * oracle used to validate and benchmark future heuristics and GPU kernels.
 */
export interface ConeIntersectionOraclePrecompute {
	/** Number of represented cities. */
	cityCount: number;
	/** Number of uniformly spaced azimuth samples per city. */
	azimuthSampleCount: number;
	/** Minimum distance from each city summit, in meters. */
	coneIntersectionDistanceMeters: Float32Array;
	/** Ciseled ECEF rim positions as aligned `vec4<f32>` values in meters. */
	ciseledConeRimEcef: Float32Array;
	/** Winning neighbor city index, or {@link UNUSED_INDEX} when no cone clips the ray. */
	winningNeighborCityIndexes: Uint32Array;
	/** Winning neighbor face index, or {@link UNUSED_INDEX} when no cone clips the ray. */
	winningFaceIndexes: Uint32Array;
	/** Number of neighbor faces tested for every ray. */
	testedFaceCounts: Uint32Array;
}

/**
 * Final cone reduction output after optional country clipping.
 *
 * The geometry is already ready to display and remains independent of any
 * renderer-specific projection or style pass.
 */
export interface FinalConePrecompute {
	/** Number of represented cities. */
	cityCount: number;
	/** Number of uniformly spaced azimuth samples per city. */
	azimuthSampleCount: number;
	/**
	 * Final 3D cone geometry ready for rendering, as aligned `vec4<f32>` values
	 * in the display projection space selected at the compute boundary.
	 *
	 * The buffer remains independent of the renderer. It is already in the
	 * 3D frame expected by the next visual stage.
	 */
	finalConeGeometryEcef: Float32Array;
}

/** Final country emission output after boundary clipping and projection selection. */
export interface FinalCountryPrecompute {
	/** Number of countries or retained country parts represented by the geometry. */
	countryCount: number;
	/** Final render-ready country geometries for the Babylon adapter. */
	countryGeometries: readonly CountryRenderPreGeometry[];
	/** Final-country diagnostics. */
	diagnostics: DatasetDiagnostic[];
}

/**
 * Exhaustive intersection output produced with symmetric-ray face ordering.
 *
 * The geometry remains identical to the oracle because every retained face is
 * still tested. Visit orders characterize how quickly the preferred ordering
 * discovers the final winning face before any pruning strategy is introduced.
 */
export interface SymmetricConeIntersectionPrecompute extends ConeIntersectionOraclePrecompute {
	/**
	 * One-based visit order of the final winning face across all neighbor faces.
	 *
	 * Rays without a cone intersection contain {@link UNUSED_INDEX}.
	 */
	winningFaceVisitOrders: Uint32Array;
}

/** Options controlling the CPU alpha-aware priority-window characterization. */
export interface AlphaAwareConeIntersectionOptions {
	/** Alpha of the reference Road surface for the represented year, in radians. */
	roadAlphaRadians: number;
	/**
	 * Number of faces inspected on both sides of `phiB0` for nearby fast supports.
	 *
	 * This parameter changes only visit priority. It never removes a face.
	 */
	bilateralNeighborhoodFaceCount: number;
	/** Tolerance used when comparing sampled alpha values with Road alpha. */
	alphaEpsilonRadians?: number;
}

/** Options controlling the alpha-aware CPU block-pruned traversal. */
export interface AlphaAwareBlockPrunedConeIntersectionOptions extends AlphaAwareConeIntersectionOptions {
	/**
	 * Number of consecutive faces grouped into one conservative block.
	 *
	 * Blocks are pruned only when their conservative entry bound cannot improve
	 * the current best distance.
	 */
	blockFaceCount: number;
	/**
	 * Enables conservative block pruning.
	 *
	 * The default runtime behavior is pruning-on when this parameter is absent.
	 * Setting it to `false` keeps the block structure but disables rejection.
	 */
	pruningEnabled?: boolean;
}

/**
 * Exhaustive intersection output produced with an alpha-aware priority window.
 *
 * Every retained face is still tested. The additional buffers characterize
 * the size and usefulness of the priority window before conservative pruning
 * is introduced.
 */
export interface AlphaAwareConeIntersectionPrecompute extends SymmetricConeIntersectionPrecompute {
	/** Total number of priority-window faces accumulated across neighbors for each ray. */
	priorityFaceCounts: Uint32Array;
	/** Priority-window faces classified as touching a fast alpha sample. */
	priorityFastFaceCounts: Uint32Array;
	/** `1` when the final winning face belonged to its neighbor's priority window. */
	winningFacePriorityFlags: Uint8Array;
}

/**
 * Exhaustive intersection output produced with alpha-aware conservative blocks.
 *
 * The geometry still matches the oracle. Additional counters quantify how many
 * blocks were kept or rejected by the conservative `blockEntryT` bound.
 */
export interface AlphaAwareBlockPrunedConeIntersectionPrecompute extends AlphaAwareConeIntersectionPrecompute {
	/** Total number of conservative blocks visited for each ray. */
	blockCounts: Uint32Array;
	/** Number of conservative blocks rejected by `blockEntryT >= bestT` for each ray. */
	prunedBlockCounts: Uint32Array;
}
