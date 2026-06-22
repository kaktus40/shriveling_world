import {
	createDefaultComputeBackendRegistry,
	createWebGl2ComputeBackendDescriptor,
	createWebGpuComputeBackendDescriptor,
	createComputeSession,
	type ComputeSession,
	type ComputeBenchmarkReport,
	type ComputeConeIntersectionStrategy,
	type ComputeProgressEvent,
	type ComputeProfile,
	type ComputeProfileSelection,
	type ComputeResult,
} from '$lib/compute';
import {
	benchmarkConeIntersectionAlphaAwareNeighborhoodSweepCpu,
	type AlphaAwareNeighborhoodBenchmarkReport,
} from '$lib/domain/precompute';
import type { ProjectionMode, ProjectionSettings } from '$lib/shared/math';
import { createDefaultConePipelineOptions } from '$lib/application/validation';
import {
	benchmarkWorkspaceAnnualConeIntersectionCache,
	type WorkspaceAnnualCacheReport,
} from './annual-cache';
import type { WorkspaceDatasetSnapshot } from './catalog';

/** Compute profile and benchmark exposed by the dataset workspace. */
export interface WorkspaceComputeResult {
	selection: ComputeProfileSelection;
	benchmark: ComputeBenchmarkReport;
	alphaAwareSweep?: AlphaAwareNeighborhoodBenchmarkReport;
	annualCache?: WorkspaceAnnualCacheReport;
	result: ComputeResult;
}

/** Profile request supported by the workspace compute preview. */
export interface WorkspaceComputeRequest {
	profile?: ComputeProfile;
	forced?: ComputeProfile;
	allowFallback?: boolean;
	benchmark?: boolean;
	dynamicYear?: number;
	projectionStart?: ProjectionMode;
	projectionEnd?: ProjectionMode;
	projectionPercent?: number;
	projectionSettings?: ProjectionSettings;
	projectionStartSettings?: ProjectionSettings;
	projectionEndSettings?: ProjectionSettings;
	onProgress?: (event: ComputeProgressEvent) => void;
	curve?: {
		enabled?: boolean;
		year?: number;
		pointsPerCurve?: number;
		curvePosition?: 'above' | 'below' | 'below-when-possible' | 'stick-to-cone';
		coefficient?: number;
	};
	coneIntersectionStrategy?: ComputeConeIntersectionStrategy;
}

/**
 * Runs the compute backend on one workspace snapshot.
 *
 * The current migration ships the CPU reference backend first. The same
 * contract will later be used by WebGL2 and WebGPU without changing the
 * workspace API.
 */
export async function computeWorkspaceDataset(
	workspace: WorkspaceDatasetSnapshot,
	request: WorkspaceComputeRequest = {},
	session?: ComputeSession,
): Promise<WorkspaceComputeResult> {
	const runtime = session ?? createWorkspaceComputeSession();
	const shouldDispose = session === undefined;
	const coneOptions = createDefaultConePipelineOptions(workspace.pipeline.preparedDataset);
	const shouldBenchmark = request.benchmark ?? true;
	const dynamicYear = request.dynamicYear ?? workspace.pipeline.preparedDataset.speedTimeline.span.beginYear;
	try {
		// Log requested profile and dataset to help diagnose fallback behavior.
		try {
			console.debug('computeWorkspaceDataset: dataset=', workspace.datasetName,
				'request=', request.profile ?? 'unset', 'forced=', request.forced ?? 'none');
			// Ask the session which profile would be selected given the current registry and request.
			const selection = await runtime.selectProfile({ preferred: request.profile, forced: request.forced, allowFallback: request.allowFallback ?? true });
			console.debug('computeWorkspaceDataset: profile selection=', selection);
		} catch (selError) {
			console.debug('computeWorkspaceDataset: profile selection probe failed:', selError);
		}

		const result = await runtime.computeFrame(
			{
				sourceFiles: workspace.files,
				geojsonSources: workspace.geojsonEntries,
			},
			{
				profileRequest: {
						preferred: request.profile,
						forced: request.forced,
						allowFallback: request.allowFallback ?? true,
				},
				benchmark: request.benchmark ?? true,
				boundaryRaycast: { azimuthSampleCount: 360 },
				staticTown: { sectorCount: 360, neighborLimit: Math.min(Math.max(workspace.pipeline.preparedDataset.cityCount - 1, 0), 16) },
				dynamicYear,
				projection: request.projectionStart && request.projectionEnd
						? {
							start: request.projectionStart,
							end: request.projectionEnd,
							percent: request.projectionPercent ?? 0,
							settings: request.projectionSettings,
							startSettings: request.projectionStartSettings ?? request.projectionSettings,
							endSettings: request.projectionEndSettings ?? request.projectionSettings,
						}
						: undefined,
				onProgress: request.onProgress,
				rawCone: {
						shape: coneOptions.shape,
						azimuthSampleCount: coneOptions.azimuthSampleCount,
						coneLengthMeters: coneOptions.coneLengthMeters,
						attenuationRadians: coneOptions.attenuationRadians,
				},
				curve: request.curve?.enabled === true
						? {
							enabled: true,
							year: request.curve.year ?? dynamicYear,
							pointsPerCurve: request.curve.pointsPerCurve ?? 15,
							curvePosition: request.curve.curvePosition ?? 'above',
							coefficient: request.curve.coefficient ?? 1,
						}
						: undefined,
				coneIntersection: {
						enabled: true,
						strategy: request.coneIntersectionStrategy ?? 'oracle',
				},
			},
			{
				preferred: request.profile,
				forced: request.forced,
				allowFallback: request.allowFallback ?? true,
			},
		);
		const alphaAwareSweep =
			request.coneIntersectionStrategy === 'alpha-aware-order' ||
			request.coneIntersectionStrategy === 'alpha-aware-block-pruned'
				? result.coneIntersections && result.rawCones && result.staticTown && result.dynamicTown
					? benchmarkConeIntersectionAlphaAwareNeighborhoodSweepCpu(
							result.staticTown,
							result.rawCones,
							{
								roadAlphaRadians: result.dynamicTown.roadAlphaRadians,
							},
							buildAlphaAwareNeighborhoodFaceCounts(result.rawCones.azimuthSampleCount),
							{ warmupIterations: 0, measurementIterations: 1 },
						)
				: undefined
				: undefined;
		const annualCache = shouldBenchmark
			? benchmarkWorkspaceAnnualConeIntersectionCache(workspace.pipeline.preparedDataset)
			: undefined;
		return {
			selection: result.selection,
			benchmark: result.benchmark,
			alphaAwareSweep,
			annualCache,
			result,
		};
	} finally {
		if (shouldDispose) {
			await runtime.dispose();
		}
	}
}

/** Public export documented for Typedoc. */
export function createWorkspaceComputeSession(): ComputeSession {
	return createComputeSession(createWorkspaceComputeBackendRegistry());
}

function createWorkspaceComputeBackendRegistry() {
        const registry: any = {
                webgl2: createWebGl2ComputeBackendDescriptor(),
                webgpu: createWebGpuComputeBackendDescriptor(),
        };

        if (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') {
            registry.cpu = createDefaultComputeBackendRegistry().cpu;
        }

        return registry;
}
function buildAlphaAwareNeighborhoodFaceCounts(azimuthSampleCount: number): readonly number[] {
	const candidateCounts = [1, 2, 4];
	return candidateCounts.filter((count) => count > 0 && count < azimuthSampleCount);
}
