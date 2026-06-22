import curveGeometryVertexShaderSource from '../../../kernels/curve-geometry/webgl2.vert?raw';
import projectionWebGl2ShaderSource from '../../../kernels/shared/projection/webgl2.glsl?raw';
import { EARTH_RADIUS_METERS } from '../../../../shared';
import type { DatasetDiagnostic } from '../../../../domain/data';
import { prepareCurveGeometryInput, prepareCurvePrecompute } from '../../../../domain/precompute';
import type { ComputeOptions, ComputeResult, StageTiming } from '../../../core';
import { measureAndRunWebGl2TransformFeedbackPass } from '../../pass-utils';
import {
	compareFloat32Buffers,
	readBackFloat32Buffer,
} from '../../validation';
import {
	createCurveGeometryProgram,
	type WebGl2CurveGeometryDispatchResources,
} from '../../buffers';
import { composeWebGl2VertexShaderSource } from '../../programs';
import { createCurveGeometryDispatchResources } from './buffers';
import type { WebGl2ComputeResources } from '../../types';
import { configureGlTransformFeedbackTargets, writeGlProjectionUniforms } from '../shared/resource-helpers';
import { DEFAULT_PROJECTION_SETTINGS, projectionModeToIndex } from '$lib/shared/math';

export interface WebGl2CurveGeometryPassInput {
	readonly gl: WebGL2RenderingContext;
	readonly result: ComputeResult;
	readonly options: ComputeOptions;
	readonly resources: WebGl2ComputeResources;
}

export interface WebGl2CurveGeometryPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
}

/** Public export documented for Typedoc. */
export async function runWebGl2CurveGeometryPass(
	input: WebGl2CurveGeometryPassInput,
): Promise<WebGl2CurveGeometryPassResult> {
	const staticTown = input.result.staticTown;
	const curveGeometry = input.result.curveGeometry;
	if (!staticTown || !curveGeometry) {
		return {
			timing: {
				stage: 'final-curves-precompute',
				scope: 'precompute',
				profile: 'webgl2',
				startedAtMs: 0,
				endedAtMs: 0,
				durationMs: 0,
			},
			diagnostics: [],
		};
	}

	const curvePrecompute = prepareCurvePrecompute(input.result.preparedDataset, staticTown);
	const curveInput = prepareCurveGeometryInput(curvePrecompute, {
		year: input.options.curve?.year ?? input.result.dynamicTown?.year ?? input.result.preparedDataset.speedTimeline.span.beginYear,
		pointsPerCurve: input.options.curve?.pointsPerCurve ?? curveGeometry.pointsPerCurve,
		curvePosition: input.options.curve?.curvePosition ?? 'above',
		coefficient: input.options.curve?.coefficient ?? 1,
	});
	if (curveInput.curveCount <= 0) {
		return {
			timing: {
				stage: 'final-curves-precompute',
				scope: 'precompute',
				profile: 'webgl2',
				startedAtMs: 0,
				endedAtMs: 0,
				durationMs: 0,
			},
			diagnostics: tagDiagnostics(curvePrecompute.diagnostics, 'webgl2'),
		};
	}

	const gl = input.gl;
	const resources = input.resources;
	const program =
		resources.programCache?.get('curve-geometry') ??
		createCurveGeometryProgram(
			gl,
			composeWebGl2VertexShaderSource(projectionWebGl2ShaderSource, curveGeometryVertexShaderSource),
		);
	const dispatchResources = createCurveGeometryDispatchResources(gl, program, {
		...curveInput,
		earthRadiusMeters: EARTH_RADIUS_METERS,
		globeRadius: input.options.projection?.settings?.globeRadius ?? DEFAULT_PROJECTION_SETTINGS.globeRadius,
		projectionInit: projectionModeToIndex(input.options.projection?.start ?? 'none'),
		projectionEnd: projectionModeToIndex(input.options.projection?.end ?? 'none'),
		projectionPercent: input.options.projection?.percent ?? 0,
		projectionReferenceLongitudeRadians:
			input.options.projection?.settings?.referenceLongitudeRadians ?? DEFAULT_PROJECTION_SETTINGS.referenceLongitudeRadians,
		projectionReferenceLatitudeRadians:
			input.options.projection?.settings?.referenceLatitudeRadians ?? DEFAULT_PROJECTION_SETTINGS.referenceLatitudeRadians,
		projectionReferenceHeightMeters:
			input.options.projection?.settings?.referenceHeightMeters ?? DEFAULT_PROJECTION_SETTINGS.referenceHeightMeters,
		projectionStandardParallel1Radians:
			input.options.projection?.settings?.standardParallel1Radians ?? DEFAULT_PROJECTION_SETTINGS.standardParallel1Radians,
		projectionStandardParallel2Radians:
			input.options.projection?.settings?.standardParallel2Radians ?? DEFAULT_PROJECTION_SETTINGS.standardParallel2Radians,
		projectionZCoefficient: input.options.projection?.settings?.zCoefficient ?? DEFAULT_PROJECTION_SETTINGS.zCoefficient,
	});
	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) {
		throw new Error('WebGL2 transform feedback allocation failed');
	}

	const { timing } = await measureAndRunWebGl2TransformFeedbackPass(
		'final-curves-precompute',
		'precompute',
		'webgl2',
		() => {
			gl.useProgram(program);
			gl.uniform4f(
				dispatchResources.uniformLocation,
				EARTH_RADIUS_METERS,
				curveInput.pointsPerCurve,
				curvePositionToCode(curveInput.curvePosition),
				curveInput.coefficient ?? 1,
			);
			writeGlProjectionUniforms(gl, {
				projection: dispatchResources.projectionUniformLocation,
				projectionSettingsA: dispatchResources.projectionSettingsALocation,
				projectionSettingsB: dispatchResources.projectionSettingsBLocation,
			}, {
				projectionInit: projectionModeToIndex(input.options.projection?.start ?? 'none'),
				projectionEnd: projectionModeToIndex(input.options.projection?.end ?? 'none'),
				projectionPercent: input.options.projection?.percent ?? 0,
				globeRadius: input.options.projection?.settings?.globeRadius ?? DEFAULT_PROJECTION_SETTINGS.globeRadius,
				referenceLongitudeRadians: input.options.projection?.settings?.referenceLongitudeRadians ?? DEFAULT_PROJECTION_SETTINGS.referenceLongitudeRadians,
				referenceLatitudeRadians: input.options.projection?.settings?.referenceLatitudeRadians ?? DEFAULT_PROJECTION_SETTINGS.referenceLatitudeRadians,
				referenceHeightMeters: input.options.projection?.settings?.referenceHeightMeters ?? DEFAULT_PROJECTION_SETTINGS.referenceHeightMeters,
				standardParallel1Radians: input.options.projection?.settings?.standardParallel1Radians ?? DEFAULT_PROJECTION_SETTINGS.standardParallel1Radians,
				standardParallel2Radians: input.options.projection?.settings?.standardParallel2Radians ?? DEFAULT_PROJECTION_SETTINGS.standardParallel2Radians,
				zCoefficient: input.options.projection?.settings?.zCoefficient ?? DEFAULT_PROJECTION_SETTINGS.zCoefficient,
			});
			bindCurveGeometryTextures(gl, dispatchResources);
			gl.bindVertexArray(dispatchResources.vertexArray);
			configureGlTransformFeedbackTargets(gl, [
				{ index: 0, buffer: dispatchResources.outputBuffer },
			]);
			gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
			gl.enable(gl.RASTERIZER_DISCARD);
			gl.beginTransformFeedback(gl.POINTS);
			gl.drawArraysInstanced(gl.POINTS, 0, curveInput.pointsPerCurve + 1, curveInput.curveCount);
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
		dispatchResources.outputBuffer,
		curveInput.curveCount * (curveInput.pointsPerCurve + 1) * 4,
	);
	if (readback) {
		diagnostics.push(
			...compareFloat32Buffers(
				'webgl2-final-curves',
				curveGeometry.positions,
				readback,
			),
		);
	}

	diagnostics.push(...tagDiagnostics(curvePrecompute.diagnostics, 'webgl2'));
	return { timing, diagnostics };
}

function bindCurveGeometryTextures(
	gl: WebGL2RenderingContext,
	resources: WebGl2CurveGeometryDispatchResources,
): void {
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, resources.curveControlPointsEcefTexture);
	const controlPointsLocation = gl.getUniformLocation(resources.program, 'u_curveControlPointsEcef');
	const thetaLocation = gl.getUniformLocation(resources.program, 'u_curveThetaRadians');
	const speedRatioLocation = gl.getUniformLocation(resources.program, 'u_curveSpeedRatio');
	const idsLocation = gl.getUniformLocation(resources.program, 'u_curveIds');
	if (!controlPointsLocation || !thetaLocation || !speedRatioLocation || !idsLocation) {
		throw new Error('WebGL2 curve geometry uniform lookup failed');
	}
	gl.uniform1i(controlPointsLocation, 0);

	gl.activeTexture(gl.TEXTURE1);
	gl.bindTexture(gl.TEXTURE_2D, resources.curveThetaRadiansTexture);
	gl.uniform1i(thetaLocation, 1);

	gl.activeTexture(gl.TEXTURE2);
	gl.bindTexture(gl.TEXTURE_2D, resources.curveSpeedRatioTexture);
	gl.uniform1i(speedRatioLocation, 2);

	gl.activeTexture(gl.TEXTURE3);
	gl.bindTexture(gl.TEXTURE_2D, resources.curveIdsTexture);
	gl.uniform1i(idsLocation, 3);
}

function curvePositionToCode(position: 'above' | 'below' | 'below-when-possible' | 'stick-to-cone'): number {
	switch (position) {
		case 'above':
			return 0;
		case 'below':
			return 1;
		case 'below-when-possible':
			return 2;
		case 'stick-to-cone':
			return 3;
	}
}

function tagDiagnostics<T extends { severity: 'warning' | 'error'; code: string; profile?: string }>(
	diagnostics: readonly T[],
	profile: string,
): T[] {
	return diagnostics.map((diagnostic) =>
		diagnostic.profile === profile ? diagnostic : { ...diagnostic, profile },
	);
}
