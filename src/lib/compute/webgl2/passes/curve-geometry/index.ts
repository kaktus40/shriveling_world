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
import { runGlTransformFeedbackPass, writeGlProjectionUniforms } from '../shared/resource-helpers';
import { bindGlTextureSamplers } from '../../pass-bindings';
import { DEFAULT_PROJECTION_SETTINGS, projectionModeToIndex } from '$lib/shared/math';

export interface WebGl2CurveGeometryPassInput {
	readonly gl: WebGL2RenderingContext;
	readonly result: ComputeResult;
	readonly options: ComputeOptions;
	readonly resources: WebGl2ComputeResources;
	readonly onProgress?: (detail: string) => void;
}

export interface WebGl2CurveGeometryPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
}

/** Public export documented for Typedoc. */
export async function runWebGl2CurveGeometryPass(
	input: WebGl2CurveGeometryPassInput,
): Promise<WebGl2CurveGeometryPassResult> {
	const emitProgress = (detail: string): void => {
		input.onProgress?.(detail);
	};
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
	emitProgress('Preparing WebGL2 curve geometry dispatch resources.');
	const dispatchResources = createCurveGeometryDispatchResources(gl, program, {
		...curveInput,
		earthRadiusMeters: EARTH_RADIUS_METERS,
		globeRadius: input.options.projection?.startSettings?.globeRadius
			?? input.options.projection?.endSettings?.globeRadius
			?? input.options.projection?.settings?.globeRadius
			?? DEFAULT_PROJECTION_SETTINGS.globeRadius,
		projectionInit: projectionModeToIndex(input.options.projection?.start ?? 'none'),
		projectionEnd: projectionModeToIndex(input.options.projection?.end ?? 'none'),
		projectionPercent: input.options.projection?.percent ?? 0,
		projectionStartSettings: input.options.projection?.startSettings ?? input.options.projection?.settings ?? DEFAULT_PROJECTION_SETTINGS,
		projectionEndSettings: input.options.projection?.endSettings ?? input.options.projection?.settings ?? DEFAULT_PROJECTION_SETTINGS,
	});
	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) {
		throw new Error('WebGL2 transform feedback allocation failed');
	}

	emitProgress('Dispatching WebGL2 curve geometry transform feedback pass.');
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
				projectionSettingsStartA: dispatchResources.projectionSettingsStartALocation,
				projectionSettingsStartB: dispatchResources.projectionSettingsStartBLocation,
				projectionSettingsEndA: dispatchResources.projectionSettingsEndALocation,
				projectionSettingsEndB: dispatchResources.projectionSettingsEndBLocation,
			}, {
				projectionInit: projectionModeToIndex(input.options.projection?.start ?? 'none'),
				projectionEnd: projectionModeToIndex(input.options.projection?.end ?? 'none'),
				projectionPercent: input.options.projection?.percent ?? 0,
				globeRadius: input.options.projection?.startSettings?.globeRadius
					?? input.options.projection?.endSettings?.globeRadius
					?? input.options.projection?.settings?.globeRadius
					?? DEFAULT_PROJECTION_SETTINGS.globeRadius,
				startSettings: input.options.projection?.startSettings ?? input.options.projection?.settings ?? DEFAULT_PROJECTION_SETTINGS,
				endSettings: input.options.projection?.endSettings ?? input.options.projection?.settings ?? DEFAULT_PROJECTION_SETTINGS,
			});
			bindCurveGeometryTextures(gl, dispatchResources);
			runGlTransformFeedbackPass(gl, transformFeedback, dispatchResources.vertexArray, [
				{ index: 0, buffer: dispatchResources.outputBuffer },
			], () => {
				gl.drawArraysInstanced(gl.POINTS, 0, curveInput.pointsPerCurve + 1, curveInput.curveCount);
			});
			gl.finish();
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
	emitProgress('Reading back WebGL2 curve geometry output.');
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
	emitProgress('WebGL2 curve geometry pass completed.');
	return { timing, diagnostics };
}

function bindCurveGeometryTextures(
	gl: WebGL2RenderingContext,
	resources: WebGl2CurveGeometryDispatchResources,
): void {
	const controlPointsLocation = gl.getUniformLocation(resources.program, 'u_curveControlPointsEcef');
	const thetaLocation = gl.getUniformLocation(resources.program, 'u_curveThetaRadians');
	const speedRatioLocation = gl.getUniformLocation(resources.program, 'u_curveSpeedRatio');
	const idsLocation = gl.getUniformLocation(resources.program, 'u_curveIds');
	if (!controlPointsLocation || !thetaLocation || !speedRatioLocation || !idsLocation) {
		throw new Error('WebGL2 curve geometry uniform lookup failed');
	}
	bindGlTextureSamplers(gl, [
		{ unit: 0, texture: resources.curveControlPointsEcefTexture, uniformLocation: controlPointsLocation },
		{ unit: 1, texture: resources.curveThetaRadiansTexture, uniformLocation: thetaLocation },
		{ unit: 2, texture: resources.curveSpeedRatioTexture, uniformLocation: speedRatioLocation },
		{ unit: 3, texture: resources.curveIdsTexture, uniformLocation: idsLocation },
	]);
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
