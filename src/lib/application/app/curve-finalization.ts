import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import type { CurveSettings } from './curve-settings';

export interface CurveMeshDescriptor {
	readonly name: string;
	readonly path: readonly Vector3[];
	readonly edgeIndex: number;
	readonly originCityIndex: number;
	readonly destinationCityIndex: number;
	readonly opacity: number;
	readonly color: readonly [number, number, number];
}

export interface CurveFinalizationInput {
	readonly preparedDataset: PreparedDatasetWithTimeline;
	readonly roadAlpha: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly curveSettings: CurveSettings;
}

export interface CurveFinalizationOutput {
	readonly datasetKey: string;
	readonly curveCount: number;
	readonly pointsPerCurve: number;
	readonly curveVertexPositions: Float32Array;
	readonly curveDescriptors: readonly CurveMeshDescriptor[];
}
