import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import type { RawConePrecompute, AnnualEdgeConeSamples } from '$lib/domain/precompute';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';
import type { PreparedDataset } from '$lib/domain/data';
import type { BindableBuffer } from './types';

export interface TpaysDispatchInput {
	readonly preparedDataset: PreparedDataset;
	readonly cityContourIndexes: Int32Array;
	readonly countryContourNVectorBuffer: Float32Array;
	readonly countryContourOffsets: Int32Array;
	readonly countryContourSizes: Int32Array;
	readonly azimuthSampleCount: number;
}

export interface ConeGpuFloat32Output {
	readonly kind: 'float32';
	readonly finalConeGeometry: Float32Array;
	readonly finalConeUvs: Float32Array;
}

export interface ConeGpuNativeOutput {
	readonly kind: 'native';
	readonly finalConeGeometry: Extract<BindableBuffer, { readonly kind: 'native' }>;
	readonly finalConeUvs: Extract<BindableBuffer, { readonly kind: 'native' }>;
}

export type ConeGpuOutput = ConeGpuFloat32Output | ConeGpuNativeOutput;

export type NativeConeRimHandle = Extract<BindableBuffer, { readonly kind: 'native' }> | WebGLTexture;

export type NativeConeTConesHandle = Extract<BindableBuffer, { readonly kind: 'native' }>;

export interface ConeGpuRawConesReadbackOutput extends RawConePrecompute {
	readonly kind: 'readback';
}

export interface ConeGpuRawConesNativeOutput extends Omit<RawConePrecompute, 'rawConeRimEcef'> {
	readonly kind: 'native';
	readonly rawConeRimEcef: NativeConeRimHandle;
}

export type ConeGpuRawConesOutput = ConeGpuRawConesReadbackOutput | ConeGpuRawConesNativeOutput;

export interface ConeGpuConeIntersectionsReadbackOutput {
	readonly kind: 'readback';
	readonly tCones: Float32Array;
	readonly rawConeRimEcef: Float32Array;
	winningNeighborCityIndexes?: Uint32Array;
	winningFaceIndexes?: Uint32Array;
	testedFaceCounts?: Uint32Array;
}

export interface ConeGpuConeIntersectionsNativeOutput {
	readonly kind: 'native';
	readonly tCones: NativeConeTConesHandle;
	readonly rawConeRimEcef?: NativeConeRimHandle;
	winningNeighborCityIndexes?: Uint32Array;
	winningFaceIndexes?: Uint32Array;
	testedFaceCounts?: Uint32Array;
}

export type ConeGpuConeIntersectionsOutput = ConeGpuConeIntersectionsReadbackOutput | ConeGpuConeIntersectionsNativeOutput;

export type ConeIntersectionAlgorithmMode = 0 | 1;

export interface ConeIntersectionDispatchOptions {
    readonly includeDebugMetadata?: boolean;
    readonly stabilityLimit?: number;
    readonly algorithmMode?: ConeIntersectionAlgorithmMode;
    readonly mode?: ComputeOutputMode;
}

export type ComputeOutputMode = 'native' | 'readback';

	export interface ConeGpuEngine {
		readonly profile: 'webgpu' | 'webgl2';
		setStaticTownPrecompute(staticTown: StaticTownPrecompute): Promise<void>;
	// algorithmMode: 0 = bidirectional (runtime default), 1 = exhaustive (benchmark-only)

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
		annualConeSamples?: AnnualEdgeConeSamples,
		attenuationRadians?: number,
		options?: { readonly mode?: ComputeOutputMode },
	): Promise<ConeGpuRawConesOutput>;

	dispatchTpays(input: TpaysDispatchInput): Promise<Float32Array>;

	// ── Combined raw+final (T3: restriction + projection + UVs in one dispatch) ──
	prepareFinalCones(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void>;

	dispatchFinalCones(
		rawRimEcef: Float32Array | ConeGpuRawConesOutput | undefined,
		tPays: Float32Array,
		tCones: Float32Array | ConeGpuConeIntersectionsOutput,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
		options?: { readonly mode?: ComputeOutputMode },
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
			rawRimEcef: Float32Array | ConeGpuRawConesOutput | undefined,
			overlapCandidates: Uint32Array,
			overlapCandidateCounts: Uint32Array,
			options?: ConeIntersectionDispatchOptions,
		): Promise<ConeGpuConeIntersectionsOutput>;

	dispose(): void;
}
