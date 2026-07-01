import finalCountriesShaderSource from '../../../kernels/final-countries/webgpu.wgsl?raw';
import sharedProjectionWebGpuShaderSource from '../../../kernels/shared/projection/webgpu.wgsl?raw';
import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { buildFinalCountriesWithCachedTopology, flattenCountryIndices, flattenCountryUvs, projectionModeToIndex } from '../../../shared/final-country-geometry';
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
import type {
	WebGpuFinalCountriesContext,
	WebGpuFinalCountriesDispatchInput,
	WebGpuFinalCountriesPassResult,
} from './buffers';

/** Float count of the shared dual-projection uniform block. */
const COUNTRY_UNIFORM_FLOAT_COUNT = 24;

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

function buildCountryUniformBlock(input: WebGpuFinalCountriesDispatchInput): Float32Array {
	const totalVertices = input.countryGeometries.reduce(
		(sum, geometry) => sum + geometry.vertices.length / 3,
		0,
	);
	const extrusionHeightMeters =
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (Math.max(0, Math.min(100, input.extrusionPercent)) / 100);
	const projectionStartSettings: ProjectionSettings = input.projectionStartSettings;
	const projectionEndSettings: ProjectionSettings = input.projectionEndSettings;
	return packProjectionDualSettingsUniformBlock(
		[totalVertices, EARTH_RADIUS_METERS, extrusionHeightMeters, projectionStartSettings.globeRadius],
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
	);
}

/**
 * Allocates the persistent WebGPU resources for the final-country kernel.
 * Returns null when the dataset has no country vertices.
 */
export function prepareWebGpuFinalCountriesContext(
	device: GPUDevice,
	countryGeometries: readonly CountryRenderPreGeometry[],
): WebGpuFinalCountriesContext | null {
	const vertexPayload = buildVertexPayload(countryGeometries);
	if (vertexPayload.length === 0) {
		return null;
	}
	const shaderModule = createWebGpuShaderModule(
		device,
		[sharedProjectionWebGpuShaderSource, finalCountriesShaderSource].join('\n'),
	);
	const pipeline = createWebGpuComputePipeline(device, shaderModule);
	const inputVertices = createAndWriteWebGpuBuffer(
		device,
		WEBGPU_BUFFER_USAGE.STORAGE | WEBGPU_BUFFER_USAGE.COPY_SRC,
		vertexPayload,
	);
	const uniformBuffer = createWebGpuBuffer(
		device,
		COUNTRY_UNIFORM_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT,
		WEBGPU_BUFFER_USAGE.UNIFORM | WEBGPU_BUFFER_USAGE.COPY_DST,
	);
	const outputVertices = createWebGpuBuffer(
		device,
		(vertexPayload.length / 4) * 3 * Float32Array.BYTES_PER_ELEMENT,
		WEBGPU_BUFFER_USAGE.STORAGE | WEBGPU_BUFFER_USAGE.COPY_SRC,
	);
	const bindGroup = createWebGpuBindGroup(device, pipeline, [
		{ binding: 0, buffer: inputVertices },
		{ binding: 1, buffer: uniformBuffer },
		{ binding: 2, buffer: outputVertices },
	]);
	return {
		device,
		shaderModule,
		pipeline,
		inputVertices,
		uniformBuffer,
		outputVertices,
		bindGroup,
		vertexCount: vertexPayload.length / 4,
		countryGeometries,
		cachedCountryTriangleIndices: flattenCountryIndices(countryGeometries),
		cachedCountryUvCoordinates: flattenCountryUvs(countryGeometries),
	};
}

/** Releases all GPU resources held by a WebGPU final-country context. */
export function disposeWebGpuFinalCountriesContext(context: WebGpuFinalCountriesContext | null): void {
	if (!context) {
		return;
	}
	context.inputVertices.destroy();
	context.uniformBuffer.destroy();
	context.outputVertices.destroy();
}

/**
 * Rewrites the projection uniforms, dispatches the persistent WebGPU
 * final-country kernel, and reads back Babylon-ready vertices.
 */
export async function runWebGpuFinalCountriesPass(
	context: WebGpuFinalCountriesContext,
	input: WebGpuFinalCountriesDispatchInput,
): Promise<WebGpuFinalCountriesPassResult> {
	context.device.queue.writeBuffer(context.uniformBuffer, 0, buildCountryUniformBlock(input));
	await dispatchWebGpuComputePass(
		context.device,
		context.device.queue,
		context.pipeline,
		context.bindGroup,
		[Math.max(Math.ceil(context.vertexCount / 64), 1), 1, 1],
	);
	const projectedVertices = await readBackFloat32Buffer(
		context.device,
		context.outputVertices,
		context.vertexCount * 3,
	);
	return {
		finalCountries: buildFinalCountriesWithCachedTopology(
			input,
			projectedVertices,
			context.cachedCountryTriangleIndices,
			context.cachedCountryUvCoordinates,
		),
	};
}
