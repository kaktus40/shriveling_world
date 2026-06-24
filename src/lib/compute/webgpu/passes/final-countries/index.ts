import finalCountriesShaderSource from '../../../kernels/final-countries/webgpu.wgsl?raw';
import sharedProjectionWebGpuShaderSource from '../../../kernels/shared/projection/webgpu.wgsl?raw';
import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import type { AppProjectionMode } from '$lib/application/app/projection';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { FinalCountries } from '$lib/domain/precompute';
import {
	createAndWriteWebGpuBuffer,
	createWebGpuBindGroup,
	createWebGpuBuffer,
	createWebGpuComputePipeline,
	createWebGpuShaderModule,
	dispatchWebGpuComputePass,
	WEBGPU_BUFFER_USAGE,
	readBackFloat32Buffer,
} from '../../../gpu/runtime';
import {
	packProjectionDualSettingsUniformBlock,
	toProjectionSettingsUniformInput,
} from '../../../shared/projection-uniforms';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import type { ProjectionSettings } from '$lib/application/app/projection';
import type { WebGpuFinalCountriesPassInput, WebGpuFinalCountriesPassResult } from './buffers';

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
	input: WebGpuFinalCountriesPassInput,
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

/** Runs the WebGPU native final-country shader and returns Babylon-ready buffers. */
export async function runWebGpuFinalCountriesPass(
	input: WebGpuFinalCountriesPassInput,
): Promise<WebGpuFinalCountriesPassResult> {
	const vertexPayload = buildVertexPayload(input.countryGeometries);
	if (vertexPayload.length === 0) {
		return {
			finalCountries: buildFinalCountries(input, new Float32Array(0)),
		};
	}

	const shaderModule = createWebGpuShaderModule(
		input.device,
		[sharedProjectionWebGpuShaderSource, finalCountriesShaderSource].join('\n'),
	);
	const pipeline = createWebGpuComputePipeline(input.device, shaderModule);
	const extrusionHeightMeters =
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (Math.max(0, Math.min(100, input.extrusionPercent)) / 100);
	const projectionStartSettings: ProjectionSettings = input.projectionStartSettings;
	const projectionEndSettings: ProjectionSettings = input.projectionEndSettings;
	const inputVertices = createAndWriteWebGpuBuffer(
		input.device,
		WEBGPU_BUFFER_USAGE.STORAGE | WEBGPU_BUFFER_USAGE.COPY_SRC,
		vertexPayload,
	);
	const uniformBuffer = createAndWriteWebGpuBuffer(
		input.device,
		WEBGPU_BUFFER_USAGE.UNIFORM | WEBGPU_BUFFER_USAGE.COPY_DST,
		packProjectionDualSettingsUniformBlock(
			[vertexPayload.length / 4, EARTH_RADIUS_METERS, extrusionHeightMeters, projectionStartSettings.globeRadius],
			{
				projectionInit: projectionModeToIndex(input.projectionStart),
				projectionEnd: projectionModeToIndex(input.projectionEnd),
				projectionPercent: input.projectionPercent,
				globeRadius: projectionStartSettings.globeRadius,
			},
			{
				start: toProjectionSettingsUniformInput(projectionStartSettings),
				end: toProjectionSettingsUniformInput(projectionEndSettings),
			},
		),
	);
	const outputVertices = createWebGpuBuffer(
		input.device,
		(vertexPayload.length / 4) * 3 * Float32Array.BYTES_PER_ELEMENT,
		WEBGPU_BUFFER_USAGE.STORAGE | WEBGPU_BUFFER_USAGE.COPY_SRC,
	);
	const bindGroup = createWebGpuBindGroup(input.device, pipeline, [
		{ binding: 0, buffer: inputVertices },
		{ binding: 1, buffer: uniformBuffer },
		{ binding: 2, buffer: outputVertices },
	]);

	await dispatchWebGpuComputePass(
		input.device,
		input.device.queue,
		pipeline,
		bindGroup,
		[Math.max(Math.ceil((vertexPayload.length / 4) / 64), 1), 1, 1],
	);

	const projectedVertices = await readBackFloat32Buffer(
		input.device,
		outputVertices,
		(vertexPayload.length / 4) * 3,
	);
	inputVertices.destroy();
	uniformBuffer.destroy();
	outputVertices.destroy();

	return {
		finalCountries: buildFinalCountries(input, projectedVertices),
	};
}
