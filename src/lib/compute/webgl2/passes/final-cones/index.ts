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
import { runGlTransformFeedbackPass, writeGlProjectionUniforms } from '../shared/resource-helpers';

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
	readonly projectionStartSettings?: ProjectionSettings;
	readonly projectionEndSettings?: ProjectionSettings;
	readonly finalConeRestrictionMode?: 'raw' | 'country-only' | 'cones-only' | 'country-and-cones';
	readonly onProgress?: (detail: string) => void;
}

export interface WebGl2FinalConesPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
}

/** Public export documented for Typedoc. */
export async function runWebGl2FinalConePass(
	input: WebGl2FinalConesPassInput,
): Promise<WebGl2FinalConesPassResult> {
	const emitProgress = (detail: string): void => {
		input.onProgress?.(detail);
	};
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
	emitProgress('Preparing WebGL2 final cones dispatch resources.');
	const dispatchResources = createFinalConesDispatchResources(input.gl, program, {
		rawConeRimEcef: input.rawConeRimEcefBuffer,
		ciseledConeRimEcef: input.ciseledConeRimEcefBuffer,
		townBoundaryAngular: input.townBoundaryAngularBuffer,
		townBoundaryEcef: input.townBoundaryEcefBuffer,
		cityCount,
		azimuthSampleCount,
		earthRadiusMeters: EARTH_RADIUS_METERS,
		globeRadius: input.projectionStartSettings?.globeRadius ?? input.projectionEndSettings?.globeRadius ?? DEFAULT_PROJECTION_SETTINGS.globeRadius,
		projectionGlobeRadius: input.projectionStartSettings?.globeRadius ?? input.projectionEndSettings?.globeRadius ?? DEFAULT_PROJECTION_SETTINGS.globeRadius,
		projectionInit: projectionModeToIndex(input.projectionStart ?? 'none'),
		projectionEnd: projectionModeToIndex(input.projectionEnd ?? 'none'),
		projectionPercent: input.projectionPercent ?? 0,
		projectionStartSettings: input.projectionStartSettings ?? input.projectionEndSettings ?? DEFAULT_PROJECTION_SETTINGS,
		projectionEndSettings: input.projectionEndSettings ?? input.projectionStartSettings ?? DEFAULT_PROJECTION_SETTINGS,
		finalConeRestrictionMode: encodeFinalConeRestrictionMode(input.finalConeRestrictionMode ?? 'country-and-cones'),
	});
	const transformFeedback = input.gl.createTransformFeedback();
	if (!transformFeedback) {
		throw new Error('WebGL2 transform feedback allocation failed');
	}

	emitProgress('Dispatching WebGL2 final cones transform feedback pass.');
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
				input.projectionStartSettings?.globeRadius ?? input.projectionEndSettings?.globeRadius ?? DEFAULT_PROJECTION_SETTINGS.globeRadius,
			);
			writeGlProjectionUniforms(input.gl, {
				projection: dispatchResources.projectionUniformLocation,
				projectionSettingsStartA: dispatchResources.projectionSettingsStartALocation,
				projectionSettingsStartB: dispatchResources.projectionSettingsStartBLocation,
				projectionSettingsEndA: dispatchResources.projectionSettingsEndALocation,
				projectionSettingsEndB: dispatchResources.projectionSettingsEndBLocation,
			}, {
				projectionInit: projectionModeToIndex(input.projectionStart ?? 'none'),
				projectionEnd: projectionModeToIndex(input.projectionEnd ?? 'none'),
				projectionPercent: input.projectionPercent ?? 0,
				globeRadius: input.projectionStartSettings?.globeRadius ?? input.projectionEndSettings?.globeRadius ?? DEFAULT_PROJECTION_SETTINGS.globeRadius,
				startSettings: input.projectionStartSettings ?? input.projectionEndSettings ?? DEFAULT_PROJECTION_SETTINGS,
				endSettings: input.projectionEndSettings ?? input.projectionStartSettings ?? DEFAULT_PROJECTION_SETTINGS,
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
			runGlTransformFeedbackPass(input.gl, transformFeedback, dispatchResources.vertexArray, [
				{ index: 0, buffer: dispatchResources.finalConeGeometryEcefBuffer },
			], () => {
				input.gl.drawArraysInstanced(input.gl.POINTS, 0, 1, cityCount * azimuthSampleCount);
			});
			input.gl.finish();
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
	emitProgress('Reading back WebGL2 final cones output.');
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
	emitProgress('WebGL2 final cones pass completed.');
	return { timing, diagnostics };
}
