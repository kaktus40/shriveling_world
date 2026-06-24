import finalCountriesShaderSource from '../../../kernels/final-countries/webgpu.wgsl?raw';
import sharedProjectionWebGpuShaderSource from '../../../kernels/shared/projection/webgpu.wgsl?raw';
import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { buildFinalCountries, projectionModeToIndex } from '../../../shared/final-country-geometry';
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
