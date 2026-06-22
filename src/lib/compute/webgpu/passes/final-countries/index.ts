import finalCountriesShaderSource from '../../../kernels/final-countries/webgpu.wgsl?raw';
import { EARTH_RADIUS_METERS } from '../../../../shared';
import {
	createWebGpuComputePipeline,
	dispatchWebGpuComputePass,
	createWebGpuBindGroup,
	measureAndDispatchWebGpuComputePass,
	resolveWebGpuShaderModule,
} from '../../../gpu';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { FinalCountryPrecompute } from '../../../../domain/precompute';
import type { ComputeOptions, ComputeResult, StageTiming } from '../../../core';
import { createZeroStageTiming } from '../../../core/timing';
import type { WebGpuComputeContext, WebGpuComputeResources } from '../../types';
import { compareFloat32Buffers, readBackFloat32Buffer } from '../../validation';
import { createFinalCountriesDispatchResources } from './buffers';
import { getGpuBufferUsage } from '../../../shared/compute';
import { DEFAULT_PROJECTION_SETTINGS } from '$lib/shared/math';
import {
	flattenCountryVertices,
	normalizeProjectionTransition,
	projectCountryVertices,
	projectionTransitionModeToIndex,
	rebuildCountryGeometries,
} from '../../../shared/final-country-geometry';

/** Input contract for the WebGPU final-country stage. */
export interface WebGpuFinalCountriesPassInput {
	readonly context: WebGpuComputeContext;
	readonly geojsonRun: ComputeResult['geojsonRuns'][number];
	readonly resources: WebGpuComputeResources;
	readonly options?: ComputeOptions;
	readonly onProgress?: (detail: string) => void;
}

/** Output contract for the WebGPU final-country stage. */
export interface WebGpuFinalCountriesPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
	readonly finalCountries: FinalCountryPrecompute;
}

/** Public export documented for Typedoc. */
export async function runWebGpuFinalCountriesPass(
	input: WebGpuFinalCountriesPassInput,
): Promise<WebGpuFinalCountriesPassResult> {
	const emitProgress = (detail: string): void => {
		input.onProgress?.(detail);
	};
	const countryGeometries = input.geojsonRun.boundaryPrecompute.countryGeometries;
	if (countryGeometries.length <= 0) {
		return {
			timing: createZeroStageTiming('final-countries-precompute', 'precompute', 'webgpu'),
			diagnostics: [],
			finalCountries: {
				countryCount: 0,
				countryGeometries: [],
				diagnostics: [],
			},
		};
	}

	const projection = normalizeProjectionTransition(input.options?.projection);
	const startSettings = projection.startSettings ?? projection.settings ?? DEFAULT_PROJECTION_SETTINGS;
	const endSettings = projection.endSettings ?? projection.settings ?? startSettings;
	const device = input.context.device;
	const queue = input.context.queue;
	const usage = getGpuBufferUsage();
	const resources = createFinalCountriesDispatchResources(device, usage, {
		countryGeometries,
		projectionInit: projectionTransitionModeToIndex(projection.start),
		projectionEnd: projectionTransitionModeToIndex(projection.end),
		projectionPercent: projection.percent,
		projectionGlobeRadius: startSettings.globeRadius ?? endSettings.globeRadius ?? 1,
		projectionEarthRadiusMeters: EARTH_RADIUS_METERS,
		projectionStartSettings: startSettings,
		projectionEndSettings: endSettings,
	});
	const shaderModule = resolveWebGpuShaderModule(
		device,
		input.resources.shaderModuleCache,
		'final-countries',
		finalCountriesShaderSource,
	);
	const pipeline = await createWebGpuComputePipeline(device, shaderModule);
	const bindGroup = createWebGpuBindGroup(device, pipeline, [
		{ binding: 0, resource: { buffer: resources.inputVertices.buffer } },
		{ binding: 1, resource: { buffer: resources.uniform.buffer } },
		{ binding: 2, resource: { buffer: resources.outputVertices.buffer } },
	]);

	const totalVertexFloats = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);

	emitProgress('Dispatching WebGPU final countries compute pass.');
	const { timing } = await measureAndDispatchWebGpuComputePass(
		'final-countries-precompute',
		'precompute',
		'webgpu',
		() => {
			dispatchWebGpuComputePass(
				device,
				queue,
				pipeline,
				bindGroup,
				[Math.max(Math.ceil((totalVertexFloats / 3) / 64), 1), 1, 1],
			);
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
	emitProgress('Reading back WebGPU final countries output.');
	const vertexReadback = (
		totalVertexFloats > 0 ? await readBackFloat32Buffer(device, resources.outputVertices.buffer, totalVertexFloats) : new Float32Array(0)
	) ?? new Float32Array(0);
	const sourceVertices = flattenCountryVertices(countryGeometries);
	if (vertexReadback.length > 0) {
		const expected = projectCountryVertices(sourceVertices, projection);
		diagnostics.push(...compareFloat32Buffers('webgpu-final-country-vertices', expected, vertexReadback));
	}

	const finalCountryGeometries = rebuildCountryGeometries(
		countryGeometries,
		vertexReadback.length > 0 ? vertexReadback : projectCountryVertices(sourceVertices, projection),
	);
	emitProgress('WebGPU final countries pass completed.');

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
