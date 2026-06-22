import finalCountriesVertexShaderSource from '../../../kernels/final-countries/webgl2.vert?raw';
import projectionWebGl2ShaderSource from '../../../kernels/shared/projection/webgl2.glsl?raw';
import { EARTH_RADIUS_METERS } from '../../../../shared';
import { computeFinalCountryPrecomputeCpu } from '../../../../domain/precompute';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { FinalCountryPrecompute } from '../../../../domain/precompute';
import type { ComputeProjectionOptions, ComputeResult, StageTiming } from '../../../core';
import { measureAndRunWebGl2TransformFeedbackPass } from '../../pass-utils';
import { compareFloat32Buffers, readBackFloat32Buffer } from '../../validation';
import { createFinalCountriesDispatchResources } from './buffers';
import type { WebGl2ComputeResources } from '../../types';
import { composeWebGl2VertexShaderSource } from '../../programs';
import { createFinalCountriesProgram } from '../../buffers';
import type { WebGl2FinalCountriesDispatchResources } from '../../buffers';
import { DEFAULT_PROJECTION_SETTINGS } from '$lib/shared/math';
import {
	flattenCountryVertices,
	normalizeProjectionTransition,
	projectionTransitionModeToIndex,
	rebuildCountryGeometries,
} from '../../../shared/final-country-geometry';
import { runGlTransformFeedbackPass, writeGlProjectionUniforms } from '../shared/resource-helpers';

/** Input contract for the WebGL2 final-country stage. */
export interface WebGl2FinalCountriesPassInput {
	readonly gl: WebGL2RenderingContext;
	readonly geojsonRun: ComputeResult['geojsonRuns'][number];
	readonly resources: WebGl2ComputeResources;
	readonly projection?: ComputeProjectionOptions;
	readonly onProgress?: (detail: string) => void;
}

/** Output contract for the WebGL2 final-country stage. */
export interface WebGl2FinalCountriesPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
	readonly finalCountries: FinalCountryPrecompute;
}

/** Public export documented for Typedoc. */
export async function runWebGl2FinalCountriesPass(
	input: WebGl2FinalCountriesPassInput,
): Promise<WebGl2FinalCountriesPassResult> {
	const emitProgress = (detail: string): void => {
		input.onProgress?.(detail);
	};
	const countryGeometries = input.geojsonRun.boundaryPrecompute.countryGeometries;
	const projection = normalizeProjectionTransition(input.projection);
	const startSettings = projection.startSettings ?? projection.settings ?? DEFAULT_PROJECTION_SETTINGS;
	const endSettings = projection.endSettings ?? projection.settings ?? startSettings;
	if (countryGeometries.length <= 0) {
		return {
			timing: {
				stage: 'final-countries-precompute',
				scope: 'precompute',
				profile: 'webgl2',
				startedAtMs: 0,
				endedAtMs: 0,
				durationMs: 0,
			},
			diagnostics: [],
			finalCountries: {
				countryCount: 0,
				countryGeometries: [],
				diagnostics: [],
			},
		};
	}

	const gl = input.gl;
	const program =
		input.resources.programCache?.get('final-countries') ??
		createFinalCountriesProgram(
			gl,
			composeWebGl2VertexShaderSource(projectionWebGl2ShaderSource, finalCountriesVertexShaderSource),
		);
	const dispatchResources = createFinalCountriesDispatchResources(gl, program, {
		countryGeometries,
		projectionInit: projectionTransitionModeToIndex(projection.start),
		projectionEnd: projectionTransitionModeToIndex(projection.end),
		projectionPercent: projection.percent,
		projectionGlobeRadius: startSettings.globeRadius ?? endSettings.globeRadius ?? 1,
		projectionEarthRadiusMeters: EARTH_RADIUS_METERS,
		projectionStartSettings: startSettings,
		projectionEndSettings: endSettings,
	});
	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) {
		throw new Error('WebGL2 transform feedback allocation failed');
	}

	const totalVertexFloats = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	const projectedExpected = computeFinalCountryPrecomputeCpu(input.geojsonRun.boundaryPrecompute, projection).countryGeometries;
	const expectedVertices = flattenCountryVertices(projectedExpected);

	emitProgress('Dispatching WebGL2 final countries transform feedback pass.');
	const { timing } = await measureAndRunWebGl2TransformFeedbackPass(
		'final-countries-precompute',
		'precompute',
		'webgl2',
		() => {
			gl.useProgram(program);
			gl.uniform4f(
				dispatchResources.uniformLocation,
				totalVertexFloats / 3,
				EARTH_RADIUS_METERS,
				countryGeometries.length,
				projection.settings?.globeRadius ?? 1,
			);
			writeGlProjectionUniforms(gl, {
				projection: dispatchResources.projectionUniformLocation,
				projectionSettingsStartA: dispatchResources.projectionSettingsStartALocation,
				projectionSettingsStartB: dispatchResources.projectionSettingsStartBLocation,
				projectionSettingsEndA: dispatchResources.projectionSettingsEndALocation,
				projectionSettingsEndB: dispatchResources.projectionSettingsEndBLocation,
			}, {
				projectionInit: projectionTransitionModeToIndex(projection.start),
				projectionEnd: projectionTransitionModeToIndex(projection.end),
				projectionPercent: projection.percent,
				globeRadius: startSettings.globeRadius ?? endSettings.globeRadius ?? 0,
				startSettings,
				endSettings,
			});
			runGlTransformFeedbackPass(gl, transformFeedback, dispatchResources.vertexArray, [
				{ index: 0, buffer: dispatchResources.outputVerticesBuffer },
			], () => {
				gl.drawArrays(gl.POINTS, 0, totalVertexFloats / 3);
			});
			gl.finish();
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
	emitProgress('Reading back WebGL2 final countries output.');
	const readback = readBackFloat32Buffer(
		gl,
		gl.TRANSFORM_FEEDBACK_BUFFER,
		dispatchResources.outputVerticesBuffer,
		totalVertexFloats,
	);
	const projectedVertices = readback ?? expectedVertices;
	if (readback) {
		diagnostics.push(...compareFloat32Buffers('webgl2-final-country-vertices', expectedVertices, readback));
	}
	emitProgress('WebGL2 final countries pass completed.');

	const finalCountryGeometries = rebuildCountryGeometries(countryGeometries, projectedVertices);
	return {
		timing,
		diagnostics,
		finalCountries: {
			countryCount: finalCountryGeometries.length,
			countryGeometries: finalCountryGeometries,
			diagnostics,
		},
	};
}
