import { Constants } from '@babylonjs/core/Engines/constants';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import type { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import type { WebGpuComputeBackend } from '$lib/compute/backends/webgpu-backend';
import finalCountriesShaderSource from '../../../kernels/final-countries/webgpu.wgsl?raw';
import sharedProjectionWebGpuShaderSource from '../../../kernels/shared/projection/webgpu.wgsl?raw';
import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { flattenCountryIndices, flattenCountryUvs, projectionModeToIndex } from '../../../shared/final-country-geometry';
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
 * Allocates persistent WebGPU resources for the final-country kernel via the
 * Babylon ComputeShader + StorageBuffer API. Returns null when the dataset
 * has no country vertices.
 */
export function prepareWebGpuFinalCountriesContext(
	backend: WebGpuComputeBackend,
	countryGeometries: readonly CountryRenderPreGeometry[],
): WebGpuFinalCountriesContext | null {
	const vertexPayload = buildVertexPayload(countryGeometries);
	if (vertexPayload.length === 0) {
		return null;
	}

	const engine = backend.getEngine();
	const inputSize = vertexPayload.byteLength;
	const uniformSize = COUNTRY_UNIFORM_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT;
	const outputFloatCount = (vertexPayload.length / 4) * 3;
	const outputSize = outputFloatCount * Float32Array.BYTES_PER_ELEMENT;

	const inputStorage = new StorageBuffer(
		engine,
		inputSize,
		Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
		'final-countries-input',
	);
	inputStorage.update(vertexPayload);

	const uniformStorage = new StorageBuffer(
		engine,
		uniformSize,
		Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
		'final-countries-uniforms',
	);

	const outputStorage = backend.createVertexStorageBuffer(outputSize, 'final-countries-output');

	const computeShader = backend.createComputeShader({
		name: 'final-countries',
		wgsl: [sharedProjectionWebGpuShaderSource, finalCountriesShaderSource].join('\n'),
		bindingsMapping: {
			input_vertices: { group: 0, binding: 0 },
			uniforms: { group: 0, binding: 1 },
			output_vertices: { group: 0, binding: 2 },
		},
	});

	return {
		computeShader,
		inputStorage,
		uniformStorage,
		outputStorage,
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
	context.inputStorage.dispose();
	context.uniformStorage.dispose();
	context.outputStorage.dispose();
}

/**
 * Rewrites the projection uniforms, dispatches the persistent WebGPU
 * final-country kernel, and returns a BindableBuffer for direct mesh binding.
 * No CPU readback.
 */
export async function runWebGpuFinalCountriesPass(
	context: WebGpuFinalCountriesContext,
	input: WebGpuFinalCountriesDispatchInput,
): Promise<WebGpuFinalCountriesPassResult> {
	const cs = context.computeShader;

	context.uniformStorage.update(buildCountryUniformBlock(input));

	cs.setStorageBuffer('input_vertices', context.inputStorage);
	cs.setStorageBuffer('uniforms', context.uniformStorage);
	cs.setStorageBuffer('output_vertices', context.outputStorage);

	if (!cs.isReady()) {
		await new Promise<void>((resolve, reject) => {
			let waited = 0;
			const poll = () => {
				if (cs.isReady()) { resolve(); return; }
				waited += 50;
				if (waited > 10000) { reject(new Error('Compute shader not ready after 10s')); return; }
				setTimeout(poll, 50);
			};
			poll();
		});
	}

	if (!cs.dispatch(Math.max(Math.ceil(context.vertexCount / 64), 1), 1, 1)) {
		throw new Error('WebGPU final-countries dispatch failed');
	}

	const vertexCount = context.vertexCount * 3;
	return {
		bindableBuffer: { kind: 'native', dataBuffer: context.outputStorage.getBuffer(), vertexCount },
	};
}
