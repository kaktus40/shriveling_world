import type { PreparedDatasetWithTimeline } from '$lib/domain/data';
import type {
	FinalConeRestrictionMode,
	ConeShape,
} from '$lib/domain/precompute';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';

/** Input contract for the cone pipeline orchestrator. */
	export interface ConePipelineInput {
	readonly preparedDataset: PreparedDatasetWithTimeline;
	readonly year: number;
	readonly angularPrecisionDeg: number;
	readonly neighborLimit?: number;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly shape: ConeShape;
	readonly coneLengthMeters: number;
	readonly ecefToAppScale: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly attenuationRadians?: number;
	readonly tPays?: Float32Array;
	readonly userScale?: number;
}

/** Raw Float32Array output from the cone pipeline (pre-descriptor). */
export interface ConePipelineOutput {
	readonly finalConeGeometry: Float32Array;
	readonly finalConeUvs: Float32Array;
}

/** Public API of the cone pipeline orchestrator. */
export interface ConePipeline {
	run(input: ConePipelineInput, gpuEngine?: ConeGpuEngine | null): Promise<ConePipelineOutput>;
	dispose(): void;
	invalidateIntersectionCache(): void;
}
