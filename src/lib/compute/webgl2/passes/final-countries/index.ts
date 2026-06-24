import finalCountriesVertexShaderSource from '../../../kernels/final-countries/webgl2.vert?raw';
import projectionWebGl2ShaderSource from '../../../kernels/shared/projection/webgl2.glsl?raw';
import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import { composeWebGl2ShaderSource, createWebGl2Buffer, createWebGl2Program, createWebGl2VertexArray, readBackWebGl2Float32Buffer, runWebGl2TransformFeedbackPass, writeWebGl2ProjectionUniforms } from '../../pass-utils';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { FinalCountries } from '$lib/domain/precompute';
import type { WebGl2FinalCountriesPassInput, WebGl2FinalCountriesPassResult } from './buffers';

function projectionModeToIndex(mode: AppProjectionMode): number {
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

function buildVertexPayload(countryGeometries: readonly CountryRenderPreGeometry[]): Float32Array {
	const totalVertices = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length / 3, 0);
	const payload = new Float32Array(totalVertices * 4);
	let offset = 0;
	for (const geometry of countryGeometries) {
		const vertexCount = geometry.vertices.length / 3;
		const bottomVertexCount = geometry.bottomVertexCount;
		for (let index = 0; index < vertexCount; index += 1) {
			const base = index * 3;
			payload[offset++] = geometry.vertices[base] ?? 0;
			payload[offset++] = geometry.vertices[base + 1] ?? 0;
			payload[offset++] = geometry.vertices[base + 2] ?? 0;
			payload[offset++] = index >= bottomVertexCount ? 1 : 0;
		}
	}
	return payload;
}

function flattenCountryIndices(countryGeometries: readonly CountryRenderPreGeometry[]): Uint32Array {
	const totalLength = countryGeometries.reduce((sum, geometry) => sum + geometry.indexes.length, 0);
	const indices = new Uint32Array(totalLength);
	let indexOffset = 0;
	let vertexOffset = 0;
	for (const geometry of countryGeometries) {
		for (let localIndex = 0; localIndex < geometry.indexes.length; localIndex += 1) {
			indices[indexOffset++] = (geometry.indexes[localIndex] ?? 0) + vertexOffset / 3;
		}
		vertexOffset += geometry.vertices.length;
	}
	return indices;
}

function flattenCountryUvs(countryGeometries: readonly CountryRenderPreGeometry[]): Float32Array {
	const totalLength = countryGeometries.reduce((sum, geometry) => sum + geometry.uvs.length, 0);
	const uvs = new Float32Array(totalLength);
	let offset = 0;
	for (const geometry of countryGeometries) {
		uvs.set(geometry.uvs, offset);
		offset += geometry.uvs.length;
	}
	return uvs;
}

function buildFinalCountries(
	input: WebGl2FinalCountriesPassInput,
	projectedVertices: Float32Array,
): FinalCountries {
	const extrusionHeightMeters =
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (Math.max(0, Math.min(100, input.extrusionPercent)) / 100);
	return {
		datasetKey: input.datasetKey,
		projection: {
			begin: projectionModeToIndex(input.projectionStart),
			end: projectionModeToIndex(input.projectionEnd),
			percent: input.projectionPercent,
		},
		extrusionHeightMeters,
		countryVertexPositions: projectedVertices,
		countryTriangleIndices: flattenCountryIndices(input.countryGeometries),
		countryUvCoordinates: flattenCountryUvs(input.countryGeometries),
	};
}

/** Runs the WebGL2 native final-country shader and returns Babylon-ready buffers. */
export async function runWebGl2FinalCountriesPass(
	input: WebGl2FinalCountriesPassInput,
): Promise<WebGl2FinalCountriesPassResult> {
	const gl = input.gl;
	const vertexPayload = buildVertexPayload(input.countryGeometries);
	if (vertexPayload.length === 0) {
		return {
			finalCountries: buildFinalCountries(input, new Float32Array(0)),
		};
	}

	const program = createWebGl2Program(
		gl,
		composeWebGl2ShaderSource(
			'#version 300 es\nprecision highp float;\nprecision highp int;\n',
			projectionWebGl2ShaderSource,
			finalCountriesVertexShaderSource,
		),
		'#version 300 es\nprecision highp float;\nout vec4 color;\nvoid main() { color = vec4(0.0); }\n',
		['tf_projectedVertex'],
	);
	const vertexArray = createWebGl2VertexArray(gl);
	const inputBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.STATIC_DRAW, vertexPayload);
	const outputBuffer = createWebGl2Buffer(gl, gl.TRANSFORM_FEEDBACK_BUFFER, gl.DYNAMIC_COPY, new Float32Array((vertexPayload.length / 4) * 3));
	const uniformsLocation = gl.getUniformLocation(program, 'u_uniforms');
	const projectionLocation = gl.getUniformLocation(program, 'u_projection');
	const projectionSettingsStartALocation = gl.getUniformLocation(program, 'u_projection_settings_start_a');
	const projectionSettingsStartBLocation = gl.getUniformLocation(program, 'u_projection_settings_start_b');
	const projectionSettingsEndALocation = gl.getUniformLocation(program, 'u_projection_settings_end_a');
	const projectionSettingsEndBLocation = gl.getUniformLocation(program, 'u_projection_settings_end_b');
	if (
		!uniformsLocation ||
		!projectionLocation ||
		!projectionSettingsStartALocation ||
		!projectionSettingsStartBLocation ||
		!projectionSettingsEndALocation ||
		!projectionSettingsEndBLocation
	) {
		throw new Error('WebGL2 final countries uniform allocation failed');
	}

	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, inputBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
	gl.enableVertexAttribArray(1);
	gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
	gl.bindVertexArray(null);

	const projectionStartSettings: ProjectionSettings = input.projectionStartSettings;
	const projectionEndSettings: ProjectionSettings = input.projectionEndSettings;
	const extrusionHeightMeters =
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (Math.max(0, Math.min(100, input.extrusionPercent)) / 100);
	gl.useProgram(program);
	gl.uniform4f(
		uniformsLocation,
		vertexPayload.length / 4,
		EARTH_RADIUS_METERS,
		extrusionHeightMeters,
		projectionStartSettings.globeRadius,
	);
	writeWebGl2ProjectionUniforms(
		gl,
		{
			projection: projectionLocation,
			projectionSettingsStartA: projectionSettingsStartALocation,
			projectionSettingsStartB: projectionSettingsStartBLocation,
			projectionSettingsEndA: projectionSettingsEndALocation,
			projectionSettingsEndB: projectionSettingsEndBLocation,
		},
		{
			projectionInit: projectionModeToIndex(input.projectionStart),
			projectionEnd: projectionModeToIndex(input.projectionEnd),
			projectionPercent: input.projectionPercent,
			globeRadius: projectionStartSettings.globeRadius,
			startSettings: {
				referenceLongitudeRadians: projectionStartSettings.referenceLongitudeRadians,
				referenceLatitudeRadians: projectionStartSettings.referenceLatitudeRadians,
				referenceHeightMeters: projectionStartSettings.referenceHeightMeters,
				standardParallel1Radians: projectionStartSettings.standardParallel1Radians,
				standardParallel2Radians: projectionStartSettings.standardParallel2Radians,
				zCoefficient: projectionStartSettings.zCoefficient,
			},
			endSettings: {
				referenceLongitudeRadians: projectionEndSettings.referenceLongitudeRadians,
				referenceLatitudeRadians: projectionEndSettings.referenceLatitudeRadians,
				referenceHeightMeters: projectionEndSettings.referenceHeightMeters,
				standardParallel1Radians: projectionEndSettings.standardParallel1Radians,
				standardParallel2Radians: projectionEndSettings.standardParallel2Radians,
				zCoefficient: projectionEndSettings.zCoefficient,
			},
		},
	);
	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) {
		throw new Error('WebGL2 transform feedback allocation failed');
	}

	runWebGl2TransformFeedbackPass(gl, transformFeedback, vertexArray, outputBuffer, () => {
		gl.drawArrays(gl.POINTS, 0, vertexPayload.length / 4);
	});
	gl.finish();

	const projectedVertices = readBackWebGl2Float32Buffer(gl, gl.TRANSFORM_FEEDBACK_BUFFER, outputBuffer, (vertexPayload.length / 4) * 3);
	return {
		finalCountries: buildFinalCountries(input, projectedVertices),
	};
}
