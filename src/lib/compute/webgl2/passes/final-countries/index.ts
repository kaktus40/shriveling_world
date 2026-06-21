import finalCountriesVertexShaderSource from '../../../kernels/final-countries/webgl2.vert?raw';
import projectionWebGl2ShaderSource from '../../../kernels/shared/projection/webgl2.glsl?raw';
import { EARTH_RADIUS_METERS } from '../../../../shared';
import { computeFinalCountryPrecomputeCpu } from '../../../../domain/precompute';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { FinalCountryPrecompute } from '../../../../domain/precompute';
import type { ComputeProjectionOptions, ComputeResult, StageTiming } from '../../../core';
import { measureAsyncStage } from '../../../core/timing';
import { compareFloat32Buffers, readBackFloat32Buffer } from '../../validation';
import { createFinalCountriesDispatchResources } from './buffers';
import type { WebGl2ComputeResources } from '../../types';
import { composeWebGl2VertexShaderSource } from '../../programs';
import { createFinalCountriesProgram } from '../../buffers';
import type { WebGl2FinalCountriesDispatchResources } from '../../buffers';
import type { WebGl2FinalCountriesDispatchInput } from '../../buffers';
import type { CountryRenderPreGeometry } from '../../../../domain/geojson';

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
	const projection = normalizeProjection(input.projection);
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
		projectionInit: projectionModeIndex(projection.start),
		projectionEnd: projectionModeIndex(projection.end),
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
	const expectedVertices = flattenFloat32Geometry(projectedExpected, (geometry) => geometry.vertices);

	const { timing } = await measureAsyncStage(
		'final-countries-precompute',
		'precompute',
		'webgl2',
		async () => {
			gl.useProgram(program);
			gl.uniform4f(
				dispatchResources.uniformLocation,
				totalVertexFloats / 3,
				EARTH_RADIUS_METERS,
				countryGeometries.length,
				projection.settings?.globeRadius ?? 1,
			);
			gl.uniform4f(
				dispatchResources.projectionUniformLocation,
				projectionModeIndex(projection.start),
				projectionModeIndex(projection.end),
				projection.percent,
				0,
			);
			gl.uniform4f(
				dispatchResources.projectionSettingsALocation,
				projection.settings?.referenceLongitudeRadians ?? 0,
				projection.settings?.referenceLatitudeRadians ?? 0,
				projection.settings?.referenceHeightMeters ?? 0,
				projection.settings?.standardParallel1Radians ?? Math.PI / 6,
			);
			gl.uniform4f(
				dispatchResources.projectionSettingsBLocation,
				projection.settings?.standardParallel2Radians ?? Math.PI / 4,
				projection.settings?.zCoefficient ?? 1,
				0,
				0,
			);
			gl.bindVertexArray(dispatchResources.vertexArray);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, dispatchResources.outputVerticesBuffer);
			gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
			gl.enable(gl.RASTERIZER_DISCARD);
			gl.beginTransformFeedback(gl.POINTS);
			gl.drawArrays(gl.POINTS, 0, totalVertexFloats / 3);
			gl.endTransformFeedback();
			gl.disable(gl.RASTERIZER_DISCARD);
			gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
			gl.bindVertexArray(null);
			gl.finish();
			return undefined;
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

function normalizeProjection(projection?: ComputeProjectionOptions): ComputeProjectionOptions {
	return {
		start: projection?.start ?? 'none',
		end: projection?.end ?? 'none',
		percent: projection?.percent ?? 0,
		settings: projection?.settings,
	};
}

function flattenFloat32Geometry(
	geometries: readonly { vertices: Float32Array }[],
	selector: (geometry: { vertices: Float32Array }) => Float32Array,
): Float32Array {
	const totalLength = geometries.reduce((sum, geometry) => sum + selector(geometry).length, 0);
	const flattened = new Float32Array(Math.max(totalLength, 1));
	let offset = 0;
	for (const geometry of geometries) {
		const segment = selector(geometry);
		flattened.set(segment, offset);
		offset += segment.length;
	}
	return flattened.subarray(0, totalLength);
}

function rebuildCountryGeometries(
	sourceGeometries: ComputeResult['geojsonRuns'][number]['boundaryPrecompute']['countryGeometries'],
	projectedVertices: Float32Array,
): CountryGeometryList {
	const geometries: CountryGeometryList = [];
	let vertexOffset = 0;
	for (const geometry of sourceGeometries) {
		const vertexLength = geometry.vertices.length;
		geometries.push({
			...geometry,
			vertices: projectedVertices.slice(vertexOffset, vertexOffset + vertexLength),
			uvs: new Float32Array(geometry.uvs),
			indexes: new Uint32Array(geometry.indexes),
		});
		vertexOffset += vertexLength;
	}
	return geometries;
}

type CountryGeometryList = FinalCountryPrecompute['countryGeometries'] extends readonly (infer Item)[] ? Item[] : CountryRenderPreGeometry[];

function projectionModeIndex(mode: ComputeProjectionOptions['start']): number {
	switch (mode) {
		case 'none':
			return 0;
		case 'equirectangular':
			return 1;
		case 'Mercator':
			return 2;
		case 'Winkel':
			return 3;
		case 'Eckert':
			return 4;
		case 'vanDerGrinten':
			return 5;
		case 'conicEquidistant':
			return 6;
		default:
			return 0;
	}
}
