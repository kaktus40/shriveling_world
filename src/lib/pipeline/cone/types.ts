import type { PreparedDatasetWithTimeline } from '$lib/domain/data';
import type {
	FinalConeRestrictionMode,
} from '$lib/domain/precompute';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { ConeGpuOutput } from '$lib/compute/backends/cone-compute-backend';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import type { DatasetComputeContext } from '$lib/domain/pipeline';

/** Input contract for the cone pipeline orchestrator. */
export interface ConePipelineInput {
	readonly preparedDataset: ConePreparedDataset;
	readonly year: number;
	readonly angularPrecisionDeg: number;
	readonly neighborLimit?: number;
	readonly sectorCount?: number;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly coneLengthMeters: number;
	readonly userScale: number;
	readonly stabilityLimit?: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly attenuationRadians?: number;
	readonly onRawConesPendingChange?: (pending: boolean) => void;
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
