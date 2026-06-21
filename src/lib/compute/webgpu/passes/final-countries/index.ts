import finalCountriesShaderSource from '../../../kernels/final-countries/webgpu.wgsl?raw';
import { EARTH_RADIUS_METERS } from '../../../../shared';
import { projectGeographicPoint, type ProjectionTransition } from '$lib/shared/math';
import {
	createWebGpuComputePipeline,
	dispatchWebGpuComputePass,
	resolveWebGpuShaderModule,
} from '../../../gpu';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { FinalCountryPrecompute } from '../../../../domain/precompute';
import type { CountryRenderPreGeometry } from '../../../../domain/geojson';
import type { ComputeOptions, ComputeResult, StageTiming } from '../../../core';
import { createZeroStageTiming, measureAsyncStage } from '../../../core/timing';
import type { WebGpuComputeContext, WebGpuComputeResources } from '../../types';
import { compareFloat32Buffers, readBackFloat32Buffer } from '../../validation';
import { createFinalCountriesDispatchResources } from './buffers';
import { getGpuBufferUsage } from '../../../shared/compute';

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

	const projection = normalizeProjection(input.options?.projection);
	const device = input.context.device;
	const queue = input.context.queue;
	const usage = getGpuBufferUsage();
	const resources = createFinalCountriesDispatchResources(device, usage, {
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

	const { timing } = await measureAsyncStage(
		'final-countries-precompute',
		'precompute',
		'webgpu',
		async () => {
			dispatchWebGpuComputePass(
				device,
				queue,
				pipeline,
				bindGroup,
				[Math.max(Math.ceil((totalVertexFloats / 3) / 64), 1), 1, 1],
			);
			return undefined;
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
	const vertexReadback = (
		totalVertexFloats > 0 ? await readBackFloat32Buffer(device, resources.outputVertices.buffer, totalVertexFloats) : new Float32Array(0)
	) ?? new Float32Array(0);
	const sourceVertices = flattenFloat32Geometry(countryGeometries, (geometry) => geometry.vertices);
	if (vertexReadback.length > 0) {
		const expected = projectCountryVertices(sourceVertices, projection);
		diagnostics.push(...compareFloat32Buffers('webgpu-final-country-vertices', expected, vertexReadback));
	}

	const finalCountryGeometries = rebuildCountryGeometries(countryGeometries, vertexReadback.length > 0 ? vertexReadback : projectCountryVertices(sourceVertices, projection));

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

function normalizeProjection(projection?: ComputeOptions['projection']): ProjectionTransition {
	return {
		start: projection?.start ?? 'none',
		end: projection?.end ?? 'none',
		percent: projection?.percent ?? 0,
		settings: projection?.settings,
	};
}

function flattenFloat32Geometry(
	geometries: readonly CountryRenderPreGeometry[],
	selector: (geometry: CountryRenderPreGeometry) => Float32Array,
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

function projectCountryVertices(vertices: Float32Array, projection: ProjectionTransition): Float32Array {
	const projected = new Float32Array(vertices.length);
	for (let offset = 0; offset < vertices.length; offset += 3) {
		const [x, y, z] = projectGeographicPoint(vertices[offset], vertices[offset + 1], vertices[offset + 2], projection);
		projected[offset] = x;
		projected[offset + 1] = y;
		projected[offset + 2] = z;
	}
	return projected;
}

function rebuildCountryGeometries(
	sourceGeometries: readonly CountryRenderPreGeometry[],
	projectedVertices: Float32Array,
): CountryRenderPreGeometry[] {
	const geometries: CountryRenderPreGeometry[] = [];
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

function projectionModeIndex(mode: ProjectionTransition['start']): number {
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
