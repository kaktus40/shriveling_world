import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import type { AnnualEdgeConeSamples } from '$lib/domain/precompute';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';
import type { PreparedDataset } from '$lib/domain/data';
import type { BindableBuffer } from './types';
import type { GpuResidentAlphaChain } from './edge-alpha-phase-runtime';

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
	/** GPU dispatch time in milliseconds (when timestamp-query is supported). */
	readonly gpuTimingsMs?: number;
}

export interface ConeGpuNativeOutput {
	readonly kind: 'native';
	readonly finalConeGeometry: Extract<BindableBuffer, { readonly kind: 'native' }>;
	readonly finalConeUvs: Extract<BindableBuffer, { readonly kind: 'native' }>;
	/** GPU dispatch time in milliseconds (when timestamp-query is supported). */
	readonly gpuTimingsMs?: number;
}

export type ConeGpuOutput = ConeGpuFloat32Output | ConeGpuNativeOutput;

export type NativeConeRimHandle = Extract<BindableBuffer, { readonly kind: 'native' }> | WebGLTexture;

export interface ConeGpuFusedConesReadbackOutput {
	readonly kind: 'readback';
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly coneLengthMeters: number;
	readonly attenuationRadians: number;
	/** vec4 per ray: xyz = raw rim ECEF, w = tCone (restriction distance). */
	readonly fusedCones: Float32Array;
	/** GPU dispatch time in milliseconds (when timestamp-query is supported). */
	readonly gpuTimingsMs?: number;
}

export interface ConeGpuFusedConesNativeOutput {
	readonly kind: 'native';
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly coneLengthMeters: number;
	readonly attenuationRadians: number;
	/** GPU-resident vec4 per ray: xyz = raw rim ECEF, w = tCone. */
	readonly fusedCones: NativeConeRimHandle;
	/** GPU dispatch time in milliseconds (when timestamp-query is supported). */
	readonly gpuTimingsMs?: number;
}

export type ConeGpuFusedConesOutput = ConeGpuFusedConesReadbackOutput | ConeGpuFusedConesNativeOutput;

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

	dispatchTpays(input: TpaysDispatchInput): Promise<Float32Array>;

	// ── Combined raw+final (T3: restriction + projection + UVs in one dispatch) ──
	prepareFinalCones(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void>;

	dispatchFinalCones(
		fusedCones: Float32Array | ConeGpuFusedConesOutput | undefined,
		tPays: Float32Array,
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

	// ── Fused cones (alpha + raw rim + intersections in one annualized output) ──
	prepareFusedCones(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: ConeIntersectionDispatchOptions,
	): Promise<void>;

	/**
	 * Computes pass A (alpha + raw rim) and pass B (cone intersections) into a
	 * fused vec4 per ray (xyz = rim ECEF, w = tCone). Each call allocates a
	 * fresh GPU object (native mode) so annualized caches can hold one per year.
	 */
	dispatchFusedCones(
		staticTown: StaticTownPrecompute,
		dynamicTown: DynamicTownPrecompute,
		coneLengthMeters: number,
		annualConeSamples?: AnnualEdgeConeSamples,
		attenuationRadians?: number,
		options?: {
			readonly mode?: ComputeOutputMode;
			readonly gpuResidentAlphaChain?: GpuResidentAlphaChain;
			readonly yearIndex?: number;
		},
	): Promise<ConeGpuFusedConesOutput>;

	/** Releases a GPU object previously returned in native mode by dispatchFusedCones. */
	releaseFusedCones(fusedCones: NativeConeRimHandle): void;

	/**
	 * Reads back fused-cones data from a GPU-resident native handle.
	 * Use this after dispatching in native mode when you need the Float32Array
	 * for parity comparison, without having paid the readback cost in the
	 * dispatch timing.
	 */
	readbackFusedCones(handle: NativeConeRimHandle, cityCount: number, azimuthSampleCount: number): Promise<Float32Array>;

	dispose(): void;
}
