import type { ConeFinalizationInputUniforms } from '../shared/final-cone-geometry';

export interface ConeGpuOutput {
	readonly finalConeGeometry: Float32Array;
	readonly finalConeUvs: Float32Array;
}

export interface ConeGpuRoadPipelineInput {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly coneLengthMeters: number;
	readonly neighborLimit: number;
	readonly cityMatrices: Float32Array;
	readonly roadAlpha: number;
	readonly citiesDict: Float32Array;
	readonly cityLinks: Float32Array;
	readonly attenuationRadians: number;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly cityPairInvariants: Float32Array;
	readonly restrictionMode: number;
	readonly finalUniforms: ConeFinalizationInputUniforms;
}

export interface ConeGpuRawConesOutput {
	readonly rawConeRimEcef: Float32Array;
}

export interface ConeGpuConeIntersectionsOutput {
	readonly tCones: Float32Array;
	readonly rawConeRimEcef?: Float32Array;
	readonly intersectionDistances?: Float32Array;
	readonly winningNeighborCityIndexes?: Uint32Array;
	readonly winningFaceIndexes?: Uint32Array;
	readonly testedFaceCounts?: Uint32Array;
}

export interface ConeIntersectionDispatchOptions {
	readonly includeDebugMetadata?: boolean;
}

export interface ConeGpuEngine {
	readonly profile: 'webgpu' | 'webgl2';

	// Optional fast path: keeps intermediate cone buffers GPU-resident.
	dispatchRoadConePipeline?(input: ConeGpuRoadPipelineInput): Promise<ConeGpuOutput>;

	// Combined raw-cones + cone-intersections (single shader, no intermediate texture)
	prepareCombinedRawIntersections?(
		cityCount: number,
		azimuthSampleCount: number,
		coneLengthMeters: number,
		neighborLimit: number,
		options?: ConeIntersectionDispatchOptions,
	): Promise<void>;

	dispatchCombinedRawIntersections?(
		cityMatrices: Float32Array,
		roadAlpha: number,
		citiesDict: Float32Array,
		cityLinks: Float32Array,
		attenuationRadians: number,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		cityPairInvariants: Float32Array,
	): Promise<ConeGpuConeIntersectionsOutput>;

	// Combined raw-cones + final-cones (single shader, no intermediate buffer, raw-only)
	prepareCombinedRawFinal?(
		cityCount: number,
		azimuthSampleCount: number,
		coneLengthMeters: number,
	): Promise<void>;

	dispatchCombinedRawFinal?(
		cityMatrices: Float32Array,
		roadAlpha: number,
		citiesDict: Float32Array,
		cityLinks: Float32Array,
		attenuationRadians: number,
		uniforms: ConeFinalizationInputUniforms,
	): Promise<ConeGpuOutput>;

	// ── Raw cones ────────────────────────────────────────────────
	prepareRawCones(
		cityCount: number,
		azimuthSampleCount: number,
		coneLengthMeters: number,
	): Promise<void>;

	dispatchRawCones(
		cityMatrices: Float32Array,
		roadAlpha: number,
		citiesDict: Float32Array,
		cityLinks: Float32Array,
		attenuationRadians: number,
	): Promise<ConeGpuRawConesOutput>;

	// ── Cone intersections (oracle) ──────────────────────────────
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

	// ── Final cones ──────────────────────────────────────────────
	prepareFinalCones(
		cityCount: number,
		azimuthSampleCount: number,
		tCones: Float32Array,
		rawRimEcef: Float32Array,
		cityMatrices: Float32Array,
	): Promise<void>;

	dispatchFinalCones(
		restrictionMode: number,
		uniforms: ConeFinalizationInputUniforms,
	): Promise<ConeGpuOutput>;

	dispose(): void;
}
