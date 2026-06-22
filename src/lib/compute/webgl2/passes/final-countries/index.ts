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
import {
	flattenCountryVertices,
	normalizeProjectionTransition,
	projectionTransitionModeToIndex,
	rebuildCountryGeometries,
} from '../../../shared/final-country-geometry';
import { configureGlTransformFeedbackTargets, writeGlProjectionUniforms } from '../shared/resource-helpers';

/** Input contract for the WebGL2 final-country stage. */
export interface WebGl2FinalCountriesPassInput {
	readonly gl: WebGL2RenderingContext;
	readonly geojsonRun: ComputeResult['geojsonRuns'][number];
	readonly resources: WebGl2ComputeResources;
	readonly projection?: ComputeProjectionOptions;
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
	const countryGeometries = input.geojsonRun.boundaryPrecompute.countryGeometries;
	const projection = normalizeProjectionTransition(input.projection);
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
		projectionGlobeRadius: projection.settings?.globeRadius ?? 1,
		projectionEarthRadiusMeters: EARTH_RADIUS_METERS,
		projectionReferenceLongitudeRadians: projection.settings?.referenceLongitudeRadians ?? 0,
		projectionReferenceLatitudeRadians: projection.settings?.referenceLatitudeRadians ?? 0,
		projectionReferenceHeightMeters: projection.settings?.referenceHeightMeters ?? 0,
		projectionStandardParallel1Radians: projection.settings?.standardParallel1Radians ?? Math.PI / 6,
		projectionStandardParallel2Radians: projection.settings?.standardParallel2Radians ?? Math.PI / 4,
		projectionZCoefficient: projection.settings?.zCoefficient ?? 1,
	});
	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) {
		throw new Error('WebGL2 transform feedback allocation failed');
	}

	const totalVertexFloats = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	const projectedExpected = computeFinalCountryPrecomputeCpu(input.geojsonRun.boundaryPrecompute, projection).countryGeometries;
	const expectedVertices = flattenCountryVertices(projectedExpected);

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
				projectionSettingsA: dispatchResources.projectionSettingsALocation,
				projectionSettingsB: dispatchResources.projectionSettingsBLocation,
			}, {
				projectionInit: projectionTransitionModeToIndex(projection.start),
				projectionEnd: projectionTransitionModeToIndex(projection.end),
				projectionPercent: projection.percent,
				globeRadius: projection.settings?.globeRadius ?? 0,
				referenceLongitudeRadians: projection.settings?.referenceLongitudeRadians ?? 0,
				referenceLatitudeRadians: projection.settings?.referenceLatitudeRadians ?? 0,
				referenceHeightMeters: projection.settings?.referenceHeightMeters ?? 0,
				standardParallel1Radians: projection.settings?.standardParallel1Radians ?? Math.PI / 6,
				standardParallel2Radians: projection.settings?.standardParallel2Radians ?? Math.PI / 4,
				zCoefficient: projection.settings?.zCoefficient ?? 1,
			});
			gl.bindVertexArray(dispatchResources.vertexArray);
			configureGlTransformFeedbackTargets(gl, [
				{ index: 0, buffer: dispatchResources.outputVerticesBuffer },
			]);
			gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
			gl.enable(gl.RASTERIZER_DISCARD);
			gl.beginTransformFeedback(gl.POINTS);
			gl.drawArrays(gl.POINTS, 0, totalVertexFloats / 3);
			gl.endTransformFeedback();
			gl.disable(gl.RASTERIZER_DISCARD);
			gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
			configureGlTransformFeedbackTargets(gl, [
				{ index: 0, buffer: null },
			]);
			gl.bindVertexArray(null);
			gl.finish();
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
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
