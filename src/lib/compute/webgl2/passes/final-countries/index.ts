import finalCountriesFragmentShaderSource from '../../../kernels/final-countries/webgl2.frag?raw';
import projectionWebGl2ShaderSource from '../../../kernels/shared/projection/webgl2.glsl?raw';
import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import {
	bindWebGl2TextureSamplers,
	composeWebGl2FragmentShaderSource,
	createWebGl2FloatTexture2D,
	createWebGl2FramebufferForTextures,
	createWebGl2Program,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2VertexArray,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32Texture,
	writeWebGl2ProjectionUniforms,
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
} from '../../pass-utils';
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

function getCountryGeometryCounts(countryGeometries: readonly CountryRenderPreGeometry[]): Uint32Array {
	const counts = new Uint32Array(countryGeometries.length);
	for (let index = 0; index < countryGeometries.length; index += 1) {
		counts[index] = Math.floor((countryGeometries[index]?.vertices.length ?? 0) / 3);
	}
	return counts;
}

function toFloat32Counts(counts: Uint32Array): Float32Array {
	const result = new Float32Array(counts.length);
	for (let index = 0; index < counts.length; index += 1) {
		result[index] = counts[index] ?? 0;
	}
	return result;
}

function getCountryVertexTextureSize(countryGeometries: readonly CountryRenderPreGeometry[]): {
	readonly width: number;
	readonly height: number;
} {
	let maxVertexCount = 0;
	for (const geometry of countryGeometries) {
		maxVertexCount = Math.max(maxVertexCount, Math.floor(geometry.vertices.length / 3));
	}
	return {
		width: Math.max(maxVertexCount, 1),
		height: Math.max(countryGeometries.length, 1),
	};
}

function buildCountryVertexTexturePayload(
	countryGeometries: readonly CountryRenderPreGeometry[],
	width: number,
	height: number,
): Float32Array {
	const payload = new Float32Array(width * height * 4);
	for (let countryIndex = 0; countryIndex < countryGeometries.length; countryIndex += 1) {
		const geometry = countryGeometries[countryIndex];
		if (!geometry) {
			continue;
		}
		const vertexCount = Math.floor(geometry.vertices.length / 3);
		const bottomVertexCount = geometry.bottomVertexCount;
		for (let vertexIndex = 0; vertexIndex < vertexCount; vertexIndex += 1) {
			const base = (countryIndex * width + vertexIndex) * 4;
			const source = vertexIndex * 3;
			payload[base] = geometry.vertices[source] ?? 0;
			payload[base + 1] = geometry.vertices[source + 1] ?? 0;
			payload[base + 2] = geometry.vertices[source + 2] ?? 0;
			payload[base + 3] = vertexIndex >= bottomVertexCount ? 1 : 0;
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

function flattenProjectedCountryVertices(
	countryGeometries: readonly CountryRenderPreGeometry[],
	projectedPixels: Float32Array,
	width: number,
): Float32Array {
	const totalVertices = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length / 3, 0);
	const flattened = new Float32Array(totalVertices * 3);
	let destinationOffset = 0;
	for (let countryIndex = 0; countryIndex < countryGeometries.length; countryIndex += 1) {
		const geometry = countryGeometries[countryIndex];
		if (!geometry) {
			continue;
		}
		const vertexCount = Math.floor(geometry.vertices.length / 3);
		for (let vertexIndex = 0; vertexIndex < vertexCount; vertexIndex += 1) {
			const sourceOffset = (countryIndex * width + vertexIndex) * 4;
			flattened[destinationOffset++] = projectedPixels[sourceOffset] ?? 0;
			flattened[destinationOffset++] = projectedPixels[sourceOffset + 1] ?? 0;
			flattened[destinationOffset++] = projectedPixels[sourceOffset + 2] ?? 0;
		}
	}
	return flattened;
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
	const { width: maxVertexCount, height: countryCount } = getCountryVertexTextureSize(input.countryGeometries);
	if (countryCount === 0 || maxVertexCount === 0) {
		return {
			finalCountries: buildFinalCountries(input, new Float32Array(0)),
		};
	}
	const countryVertexTexture = createWebGl2FloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		maxVertexCount,
		countryCount,
		buildCountryVertexTexturePayload(input.countryGeometries, maxVertexCount, countryCount),
	);
	const countryVertexCountsTexture = createWebGl2FloatTexture2D(
		gl,
		gl.R32F,
		gl.RED,
		countryCount,
		1,
		toFloat32Counts(getCountryGeometryCounts(input.countryGeometries)),
	);

	ensureWebGl2FloatRenderTargets(gl);
	const program = createWebGl2Program(
		gl,
		WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
		composeWebGl2FragmentShaderSource(projectionWebGl2ShaderSource, finalCountriesFragmentShaderSource),
	);
	const vertexArray = createWebGl2VertexArray(gl);
	const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
	const outputTexture = createWebGl2FloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		maxVertexCount,
		countryCount,
		new Float32Array(maxVertexCount * countryCount * 4),
	);
	const outputMetadataTexture = createWebGl2FloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		maxVertexCount,
		countryCount,
		new Float32Array(maxVertexCount * countryCount * 4),
	);
	const framebuffer = createWebGl2FramebufferForTextures(gl, [outputTexture, outputMetadataTexture]);
	const countryVerticesLocation = gl.getUniformLocation(program, 'u_countryVertices');
	const countryVertexCountsLocation = gl.getUniformLocation(program, 'u_countryVertexCounts');
	const uniformsLocation = gl.getUniformLocation(program, 'u_uniforms');
	const maxVertexCountLocation = gl.getUniformLocation(program, 'u_maxVertexCount');
	const projectionLocation = gl.getUniformLocation(program, 'u_projection');
	const projectionSettingsStartALocation = gl.getUniformLocation(program, 'u_projection_settings_start_a');
	const projectionSettingsStartBLocation = gl.getUniformLocation(program, 'u_projection_settings_start_b');
	const projectionSettingsEndALocation = gl.getUniformLocation(program, 'u_projection_settings_end_a');
	const projectionSettingsEndBLocation = gl.getUniformLocation(program, 'u_projection_settings_end_b');
	if (
		!countryVerticesLocation ||
		!countryVertexCountsLocation ||
		!uniformsLocation ||
		!maxVertexCountLocation ||
		!projectionLocation ||
		!projectionSettingsStartALocation ||
		!projectionSettingsStartBLocation ||
		!projectionSettingsEndALocation ||
		!projectionSettingsEndBLocation
	) {
		throw new Error('WebGL2 final countries uniform allocation failed');
	}

	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

	const projectionStartSettings: ProjectionSettings = input.projectionStartSettings;
	const projectionEndSettings: ProjectionSettings = input.projectionEndSettings;
	const extrusionHeightMeters =
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (Math.max(0, Math.min(100, input.extrusionPercent)) / 100);
	gl.useProgram(program);
	gl.uniform4f(
		uniformsLocation,
		countryCount,
		EARTH_RADIUS_METERS,
		extrusionHeightMeters,
		projectionStartSettings.globeRadius,
	);
	gl.uniform1f(maxVertexCountLocation, maxVertexCount);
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
	bindWebGl2TextureSamplers(gl, [
		{ unit: 0, texture: countryVertexTexture, uniformLocation: countryVerticesLocation },
		{ unit: 1, texture: countryVertexCountsTexture, uniformLocation: countryVertexCountsLocation },
	]);

	gl.bindVertexArray(vertexArray);
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.viewport(0, 0, maxVertexCount, countryCount);
	gl.drawArrays(gl.TRIANGLES, 0, 6);
	gl.finish();
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	gl.bindVertexArray(null);

	const projectedPixels = readBackWebGl2Float32Texture(
		gl,
		framebuffer,
		0,
		maxVertexCount,
		countryCount,
	);
	const projectedVertices = flattenProjectedCountryVertices(input.countryGeometries, projectedPixels, maxVertexCount);
	return {
		finalCountries: buildFinalCountries(input, projectedVertices),
	};
}
