import finalCountriesShaderSource from '../../../kernels/final-countries/webgpu.wgsl?raw';
import { EARTH_RADIUS_METERS } from '../../../../shared';
import {
	createWebGpuComputePipeline,
	dispatchWebGpuComputePass,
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
	const device = input.context.device;
	const queue = input.context.queue;
	const usage = getGpuBufferUsage();
	const resources = createFinalCountriesDispatchResources(device, usage, {
		countryGeometries,
		projectionInit: projectionTransitionModeToIndex(projection.start),
		projectionEnd: projectionTransitionModeToIndex(projection.end),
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
	const shaderModule = resolveWebGpuShaderModule(
		device,
		input.resources.shaderModuleCache,
		'final-countries',
		finalCountriesShaderSource,
	);
	const pipeline = await createWebGpuComputePipeline(device, shaderModule);
	const bindGroup = device.createBindGroup({
		layout: pipeline.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: resources.inputVertices.buffer } },
			{ binding: 1, resource: { buffer: resources.uniform.buffer } },
			{ binding: 2, resource: { buffer: resources.outputVertices.buffer } },
		],
	});

	const totalVertexFloats = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);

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
