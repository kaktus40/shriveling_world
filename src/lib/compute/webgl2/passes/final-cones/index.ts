import finalConesVertexShaderSource from '../../../kernels/final-cones/webgl2.vert?raw';
import { EARTH_RADIUS_METERS } from '../../../../shared';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { ComputeResult, StageTiming } from '../../../core';
import { measureAndRunWebGl2TransformFeedbackPass } from '../../pass-utils';
import {
	compareFloat32Buffers,
	readBackFloat32Buffer,
} from '../../validation';
import {
	createFinalConesProgram,
	type WebGl2FinalConesDispatchResources,
} from '../../buffers';
import { createFinalConesDispatchResources } from './buffers';
import type { WebGl2ComputeResources } from '../../types';
import { configureGlVertexArray } from '../shared/resource-helpers';
import { encodeFinalConeRestrictionMode } from '../../../shared/final-cone-restriction';
import {
	DEFAULT_PROJECTION_SETTINGS,
	type ProjectionMode,
	type ProjectionSettings,
	projectionModeToIndex,
} from '$lib/shared/math';
import { configureGlTransformFeedbackTargets, writeGlProjectionUniforms } from '../shared/resource-helpers';

export interface WebGl2FinalConesPassInput {
	readonly gl: WebGL2RenderingContext;
	readonly result: ComputeResult;
	readonly geojsonRun: ComputeResult['geojsonRuns'][number];
	readonly rawConeRimEcefBuffer: WebGLBuffer;
	readonly ciseledConeRimEcefBuffer: WebGLBuffer;
	readonly townBoundaryAngularBuffer: WebGLBuffer;
	readonly townBoundaryEcefBuffer: WebGLBuffer;
	readonly resources: WebGl2ComputeResources;
	readonly projectionStart?: ProjectionMode;
	readonly projectionEnd?: ProjectionMode;
	readonly projectionPercent?: number;
	readonly projectionSettings?: ProjectionSettings;
	readonly finalConeRestrictionMode?: 'raw' | 'country-only' | 'cones-only' | 'country-and-cones';
}

export interface WebGl2FinalConesPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
}

/** Public export documented for Typedoc. */
export async function runWebGl2FinalConePass(
	input: WebGl2FinalConesPassInput,
): Promise<WebGl2FinalConesPassResult> {
	const staticTown = input.result.staticTown;
	if (!staticTown) {
		return {
			timing: {
				stage: 'final-cones-precompute',
				scope: 'precompute',
				profile: 'webgl2',
				startedAtMs: 0,
				endedAtMs: 0,
				durationMs: 0,
			},
			diagnostics: [],
		};
	}

	const finalCones = input.geojsonRun.finalCones;
	if (!finalCones) {
		return {
			timing: {
				stage: 'final-cones-precompute',
				scope: 'precompute',
				profile: 'webgl2',
				startedAtMs: 0,
				endedAtMs: 0,
				durationMs: 0,
			},
			diagnostics: [],
		};
	}

	const cityCount = staticTown.cityCount;
	const azimuthSampleCount = input.geojsonRun.boundaryRaycast.azimuthIntervalCount;
	if (cityCount <= 0 || azimuthSampleCount <= 0) {
		return {
			timing: {
				stage: 'final-cones-precompute',
				scope: 'precompute',
				profile: 'webgl2',
				startedAtMs: 0,
				endedAtMs: 0,
				durationMs: 0,
			},
			diagnostics: [],
		};
	}

	const program = input.resources.programCache?.get('final-cones') ?? createFinalConesProgram(input.gl, finalConesVertexShaderSource);
	const dispatchResources = createFinalConesDispatchResources(input.gl, program, {
		rawConeRimEcef: input.rawConeRimEcefBuffer,
		ciseledConeRimEcef: input.ciseledConeRimEcefBuffer,
		townBoundaryAngular: input.townBoundaryAngularBuffer,
		townBoundaryEcef: input.townBoundaryEcefBuffer,
		cityCount,
		azimuthSampleCount,
		earthRadiusMeters: EARTH_RADIUS_METERS,
		globeRadius: input.projectionSettings?.globeRadius ?? 1,
		projectionInit: projectionModeToIndex(input.projectionStart ?? 'none'),
		projectionEnd: projectionModeToIndex(input.projectionEnd ?? 'none'),
		projectionPercent: input.projectionPercent ?? 0,
		projectionReferenceLongitudeRadians:
			input.projectionSettings?.referenceLongitudeRadians ?? DEFAULT_PROJECTION_SETTINGS.referenceLongitudeRadians,
		projectionReferenceLatitudeRadians:
			input.projectionSettings?.referenceLatitudeRadians ?? DEFAULT_PROJECTION_SETTINGS.referenceLatitudeRadians,
		projectionReferenceHeightMeters:
			input.projectionSettings?.referenceHeightMeters ?? DEFAULT_PROJECTION_SETTINGS.referenceHeightMeters,
		projectionStandardParallel1Radians:
			input.projectionSettings?.standardParallel1Radians ?? DEFAULT_PROJECTION_SETTINGS.standardParallel1Radians,
		projectionStandardParallel2Radians:
			input.projectionSettings?.standardParallel2Radians ?? DEFAULT_PROJECTION_SETTINGS.standardParallel2Radians,
		projectionZCoefficient: input.projectionSettings?.zCoefficient ?? DEFAULT_PROJECTION_SETTINGS.zCoefficient,
		finalConeRestrictionMode: encodeFinalConeRestrictionMode(input.finalConeRestrictionMode ?? 'country-and-cones'),
	});
	const transformFeedback = input.gl.createTransformFeedback();
	if (!transformFeedback) {
		throw new Error('WebGL2 transform feedback allocation failed');
	}

	const { timing } = await measureAndRunWebGl2TransformFeedbackPass(
		'final-cones-precompute',
		'precompute',
		'webgl2',
		() => {
			input.gl.useProgram(program);
			input.gl.uniform4f(
				dispatchResources.uniformLocation,
				EARTH_RADIUS_METERS,
				cityCount,
				azimuthSampleCount,
				input.projectionSettings?.globeRadius ?? 1,
			);
			writeGlProjectionUniforms(input.gl, {
				projection: dispatchResources.projectionUniformLocation,
				projectionSettingsA: dispatchResources.projectionSettingsALocation,
				projectionSettingsB: dispatchResources.projectionSettingsBLocation,
			}, {
				projectionInit: projectionModeToIndex(input.projectionStart ?? 'none'),
				projectionEnd: projectionModeToIndex(input.projectionEnd ?? 'none'),
				projectionPercent: input.projectionPercent ?? 0,
				globeRadius: input.projectionSettings?.globeRadius ?? 1,
				referenceLongitudeRadians: input.projectionSettings?.referenceLongitudeRadians ?? DEFAULT_PROJECTION_SETTINGS.referenceLongitudeRadians,
				referenceLatitudeRadians: input.projectionSettings?.referenceLatitudeRadians ?? DEFAULT_PROJECTION_SETTINGS.referenceLatitudeRadians,
				referenceHeightMeters: input.projectionSettings?.referenceHeightMeters ?? DEFAULT_PROJECTION_SETTINGS.referenceHeightMeters,
				standardParallel1Radians: input.projectionSettings?.standardParallel1Radians ?? DEFAULT_PROJECTION_SETTINGS.standardParallel1Radians,
				standardParallel2Radians: input.projectionSettings?.standardParallel2Radians ?? DEFAULT_PROJECTION_SETTINGS.standardParallel2Radians,
				zCoefficient: input.projectionSettings?.zCoefficient ?? DEFAULT_PROJECTION_SETTINGS.zCoefficient,
			});
			input.gl.uniform1i(
				dispatchResources.finalConeRestrictionModeLocation,
				encodeFinalConeRestrictionMode(input.finalConeRestrictionMode ?? 'country-and-cones'),
			);
			configureGlVertexArray(input.gl, dispatchResources.vertexArray, [
				{ index: 3, buffer: dispatchResources.rawConeRimEcefBuffer, size: 4, type: input.gl.FLOAT, divisor: 1 },
				{ index: 0, buffer: dispatchResources.ciseledConeRimEcefBuffer, size: 4, type: input.gl.FLOAT, divisor: 1 },
				{ index: 1, buffer: dispatchResources.townBoundaryAngularBuffer, size: 4, type: input.gl.FLOAT, divisor: 1 },
				{ index: 2, buffer: dispatchResources.townBoundaryEcefBuffer, size: 4, type: input.gl.FLOAT, divisor: 1 },
			]);
			input.gl.bindVertexArray(dispatchResources.vertexArray);
			configureGlTransformFeedbackTargets(input.gl, [
				{ index: 0, buffer: dispatchResources.finalConeGeometryEcefBuffer },
			]);
			input.gl.bindTransformFeedback(input.gl.TRANSFORM_FEEDBACK, transformFeedback);
			input.gl.enable(input.gl.RASTERIZER_DISCARD);
			input.gl.beginTransformFeedback(input.gl.POINTS);
			input.gl.drawArraysInstanced(input.gl.POINTS, 0, 1, cityCount * azimuthSampleCount);
			input.gl.endTransformFeedback();
			input.gl.disable(input.gl.RASTERIZER_DISCARD);
			input.gl.bindTransformFeedback(input.gl.TRANSFORM_FEEDBACK, null);
			configureGlTransformFeedbackTargets(input.gl, [
				{ index: 0, buffer: null },
			]);
			input.gl.bindVertexArray(null);
			input.gl.finish();
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
	const finalReadback = readBackFloat32Buffer(
		input.gl,
		input.gl.TRANSFORM_FEEDBACK_BUFFER,
		dispatchResources.finalConeGeometryEcefBuffer,
		cityCount * azimuthSampleCount * 4,
	);
	if (finalReadback) {
		diagnostics.push(
			...compareFloat32Buffers(
				'webgl2-final-cone-geometry',
				finalCones.finalConeGeometryEcef,
				finalReadback,
			),
		);
	}
	return { timing, diagnostics };
}
