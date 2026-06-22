import { type ComputeProfile } from '$lib/compute';
import {
	computeWorkspaceDataset,
	type WorkspaceComputeResult,
} from '$lib/application/workspace';
import type { ComputeSession } from '$lib/compute';
import type { WorkspaceDatasetSnapshot } from '$lib/application/workspace';
import { APP_DEFAULT_PROJECTION_SETTINGS, blendProjectionSettings } from './projection';
import type { ProjectionMode, ProjectionSettings } from '$lib/shared/math';
import type { ComputeProgressEvent } from '$lib/compute';

/** Input used by the operational app to refresh real computed geometry. */
export interface AppSceneComputeRequest {
	readonly year: number;
	readonly profile?: ComputeProfile;
	readonly forced?: ComputeProfile;
	readonly allowFallback?: boolean;
	readonly projectionStart?: ProjectionMode;
	readonly projectionEnd?: ProjectionMode;
	readonly projectionPercent?: number;
	readonly projectionStartSettings?: ProjectionSettings;
	readonly projectionEndSettings?: ProjectionSettings;
	readonly onProgress?: (event: ComputeProgressEvent) => void;
}

/**
 * Computes the real business layers consumed by the Babylon shell.
 *
 * The helper stays tiny on purpose: it delegates the heavy compute work to the
 * shared workspace orchestrator and only selects the operational defaults used
 * by the application surface.
 */
export async function loadAppSceneCompute(
	workspace: WorkspaceDatasetSnapshot,
	request: AppSceneComputeRequest,
	session?: ComputeSession,
): Promise<WorkspaceComputeResult> {
	return computeWorkspaceDataset(
		workspace,
		{
			profile: request.profile ?? 'cpu',
			forced: request.forced,
			allowFallback: request.allowFallback ?? true,
			benchmark: true,
			dynamicYear: request.year,
			projectionStart: request.projectionStart ?? 'none',
			projectionEnd: request.projectionEnd ?? 'none',
			projectionPercent: request.projectionPercent ?? 0,
			projectionSettings: blendProjectionSettings(
				request.projectionStartSettings ?? APP_DEFAULT_PROJECTION_SETTINGS,
				request.projectionEndSettings ?? APP_DEFAULT_PROJECTION_SETTINGS,
				request.projectionPercent ?? 0,
			),
			projectionStartSettings: request.projectionStartSettings ?? APP_DEFAULT_PROJECTION_SETTINGS,
			projectionEndSettings: request.projectionEndSettings ?? APP_DEFAULT_PROJECTION_SETTINGS,
			onProgress: request.onProgress,
			curve: {
				enabled: true,
				year: request.year,
				pointsPerCurve: 15,
				curvePosition: 'above',
				coefficient: 1,
			},
			coneIntersectionStrategy: 'alpha-aware-block-pruned',
		},
		session,
	);
}
