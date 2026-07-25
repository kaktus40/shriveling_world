import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import type { RawConePrecompute } from '$lib/domain/precompute';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';
import type { PreparedDataset } from '$lib/domain/data';

export interface TpaysDispatchInput {
	readonly preparedDataset: PreparedDataset;
	readonly cityContourIndexes: Int32Array;
	readonly countryContourNVectorBuffer: Float32Array;
	readonly countryContourOffsets: Int32Array;
	readonly countryContourSizes: Int32Array;
	readonly azimuthSampleCount: number;
}

export interface ConeGpuOutput {
	readonly finalConeGeometry: Float32Array;
	readonly finalConeUvs: Float32Array;
}

export interface ConeGpuConeIntersectionsOutput {
	readonly tCones: Float32Array;
	readonly rawConeRimEcef: Float32Array;
	winningNeighborCityIndexes?: Uint32Array;
	winningFaceIndexes?: Uint32Array;
	testedFaceCounts?: Uint32Array;
}

export type ConeIntersectionAlgorithmMode = 0 | 1;

export interface ConeIntersectionDispatchOptions {
    readonly includeDebugMetadata?: boolean;
    readonly stabilityLimit?: number;
    readonly algorithmMode?: ConeIntersectionAlgorithmMode;
}

export interface ConeGpuEngine {
	readonly profile: 'webgpu' | 'webgl2';
	setStaticTownPrecompute(staticTown: StaticTownPrecompute, compactPairInvariants?: Float32Array): Promise<void>;
	// algorithmMode: 0 = bidirectional (default), 1 = exhaustive

	// ── Raw cones (GPU resident buffer shared by later stages) ────────────────
	computeStaticTown(
		preparedDataset: PreparedDataset,
		sectorCount: number,
		neighborLimit: number,
	): Promise<StaticTownPrecompute>;

	prepareRawCones(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void>;

	dispatchRawCones(
		staticTown: StaticTownPrecompute,
		dynamicTown: DynamicTownPrecompute,
		coneLengthMeters: number,
		attenuationRadians?: number,
		options?: { readonly readback?: boolean },
	): Promise<RawConePrecompute>;

	dispatchTpays(input: TpaysDispatchInput): Promise<Float32Array>;

	// ── Combined raw+final (T3: restriction + projection + UVs in one dispatch) ──
	prepareCombinedRawFinal(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void>;

	dispatchCombinedRawFinal(
		rawRimEcef: Float32Array | undefined,
		tPays: Float32Array,
		tCones: Float32Array,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
		options?: { readonly readback?: boolean },
	): Promise<ConeGpuOutput>;

	// ── Cone intersections ───────────────────────────────────────
	prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: ConeIntersectionDispatchOptions,
	): Promise<void>;

	dispatchConeIntersections(
		cityMatrices: Float32Array,
		rawRimEcef: Float32Array | undefined,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		cityPairInvariants: Float32Array,
		options?: ConeIntersectionDispatchOptions & { readonly readback?: boolean },
	): Promise<ConeGpuConeIntersectionsOutput>;

	dispose(): void;
}
