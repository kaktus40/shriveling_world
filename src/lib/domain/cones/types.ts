import type { PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import type {
	FinalConeRestrictionMode,
	StaticTownPrecompute,
	DynamicTownTopology,
	EdgeAlphaAtlas,
	ModeAlphaTable,
	EdgeAlphaPhaseOutput,
} from '$lib/domain/topology';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { ConeGpuOutput } from '$lib/compute/backends/cone-compute-backend';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import type { GpuResidentAlphaChain } from '$lib/compute/backends/edge-alpha-phase-runtime';

/** Input contract for the cone pipeline orchestrator. */
export interface ConePipelineInput {
	readonly preparedDataset: ConePreparedDataset;
	readonly year: number;
	readonly azimuthSampleCount: number;
	readonly neighborLimit?: number;
	readonly sectorCount?: number;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly coneLengthMeters: number;
	readonly userScale: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly attenuationRadians?: number;
}

/** Raw output from the cone pipeline before descriptor conversion. */
export type ConePipelineOutput = ConeGpuOutput;

/** Public API of the cone pipeline orchestrator. */
export interface ConePipeline {
	run(input: ConePipelineInput, gpuEngine?: ConeGpuEngine | null, ctx?: DatasetComputeContext): Promise<ConePipelineOutput>;
	dispose(): void;
	invalidateIntersectionCache(): void;
}

export interface ConePreparedDataset extends PreparedDatasetWithTimeline {
	readonly countryContourNVectorBuffer?: Float32Array;
	readonly countryContourOffsets?: Int32Array;
	readonly countryContourSizes?: Int32Array;
	readonly cityContourIndexes?: Int32Array;
}

export interface TopologySignature {
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly yearValues: string;
	readonly sectorCount: number;
	readonly neighborLimit: number;
}

export interface DatasetComputeContext {
	readonly topologySignature: TopologySignature;
	readonly staticTown: StaticTownPrecompute;
	readonly dynamicTownTopology: DynamicTownTopology;
	readonly cityCount: number;
	readonly tPays: Float32Array;
	readonly azimuthSampleCount: number;
	readonly edgeAlphaAtlas?: EdgeAlphaAtlas;
	readonly edgeAlphaModeTable?: ModeAlphaTable;
	readonly edgeAlphaPhase?: EdgeAlphaPhaseOutput;
	readonly gpuResidentAlphaChain?: GpuResidentAlphaChain;
	readonly topologyContext?: TopologyContext;
}

export interface TopologyContext {
	readonly outputTpays: Float32Array;
	readonly cityLinks: Float32Array;
	readonly cityLinkRanges: Int32Array;
}
