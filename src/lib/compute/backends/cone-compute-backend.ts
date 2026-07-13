import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';

export interface ConeGpuOutput {
	readonly finalConeGeometry: Float32Array;
	readonly finalConeUvs: Float32Array;
}

export interface ConeGpuConeIntersectionsOutput {
	readonly tCones: Float32Array;
	readonly rawConeRimEcef?: Float32Array;
	readonly intersectionDistances?: Float32Array;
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
    // algorithmMode: 0 = bidirectional (default), 1 = exhaustive

	// ── Combined raw+final (T3: restriction + projection + UVs in one dispatch) ──
	prepareCombinedRawFinal(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void>;

	dispatchCombinedRawFinal(
		rawRimEcef: Float32Array,
		tPays: Float32Array,
		tCones: Float32Array,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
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
		rawRimEcef: Float32Array,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		cityPairInvariants: Float32Array,
	): Promise<ConeGpuConeIntersectionsOutput>;

	dispose(): void;
}
