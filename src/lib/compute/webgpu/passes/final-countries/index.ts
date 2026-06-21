import finalCountriesShaderSource from '../../../kernels/final-countries/webgpu.wgsl?raw';
import {
	createWebGpuComputePipeline,
	dispatchWebGpuComputePass,
	resolveWebGpuShaderModule,
} from '../../../gpu';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { FinalCountryPrecompute } from '../../../../domain/precompute';
import type { CountryRenderPreGeometry } from '../../../../domain/geojson';
import type { ComputeResult, StageTiming } from '../../../core';
import { createZeroStageTiming, measureAsyncStage } from '../../../core/timing';
import type { WebGpuComputeContext, WebGpuComputeResources } from '../../types';
import { compareFloat32Buffers, compareUint32Buffers, readBackFloat32Buffer, readBackUint32Buffer } from '../../validation';
import { createFinalCountriesDispatchResources } from './buffers';
import { getGpuBufferUsage } from '../../../shared/compute';

/** Input contract for the WebGPU final-country stage. */
export interface WebGpuFinalCountriesPassInput {
	readonly context: WebGpuComputeContext;
	readonly geojsonRun: ComputeResult['geojsonRuns'][number];
	readonly resources: WebGpuComputeResources;
}

/** Output contract for the WebGPU final-country stage. */
export interface WebGpuFinalCountriesPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
	readonly finalCountries: FinalCountryPrecompute;
}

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

	const device = input.context.device;
	const queue = input.context.queue;
	const usage = getGpuBufferUsage();
	const resources = createFinalCountriesDispatchResources(device, usage, {
		countryGeometries,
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
			{ binding: 1, resource: { buffer: resources.inputUvs.buffer } },
			{ binding: 2, resource: { buffer: resources.inputIndices.buffer } },
			{ binding: 3, resource: { buffer: resources.uniform.buffer } },
			{ binding: 4, resource: { buffer: resources.outputVertices.buffer } },
			{ binding: 5, resource: { buffer: resources.outputUvs.buffer } },
			{ binding: 6, resource: { buffer: resources.outputIndices.buffer } },
		],
	});

	const totalVertexFloats = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	const totalUvFloats = countryGeometries.reduce((sum, geometry) => sum + geometry.uvs.length, 0);
	const totalIndexCount = countryGeometries.reduce((sum, geometry) => sum + geometry.indexes.length, 0);
	const dispatchCount = Math.max(Math.ceil(Math.max(totalVertexFloats, totalUvFloats, totalIndexCount) / 64), 1);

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
				[dispatchCount, 1, 1],
			);
			return undefined;
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
	const vertexReadback = (
		totalVertexFloats > 0 ? await readBackFloat32Buffer(device, resources.outputVertices.buffer, totalVertexFloats) : new Float32Array(0)
	) ?? new Float32Array(0);
	const uvReadback = (
		totalUvFloats > 0 ? await readBackFloat32Buffer(device, resources.outputUvs.buffer, totalUvFloats) : new Float32Array(0)
	) ?? new Float32Array(0);
	const indexReadback = (
		totalIndexCount > 0 ? await readBackUint32Buffer(device, resources.outputIndices.buffer, totalIndexCount) : new Uint32Array(0)
	) ?? new Uint32Array(0);

	const sourceVertices = flattenFloat32Geometry(countryGeometries, (geometry) => geometry.vertices);
	const sourceUvs = flattenFloat32Geometry(countryGeometries, (geometry) => geometry.uvs);
	const sourceIndexes = flattenUint32Geometry(countryGeometries, (geometry) => geometry.indexes);

	if (vertexReadback.length > 0) {
		diagnostics.push(...compareFloat32Buffers('webgpu-final-country-vertices', sourceVertices, vertexReadback));
	}
	if (uvReadback.length > 0) {
		diagnostics.push(...compareFloat32Buffers('webgpu-final-country-uvs', sourceUvs, uvReadback));
	}
	if (indexReadback.length > 0) {
		diagnostics.push(...compareUint32Buffers('webgpu-final-country-indexes', sourceIndexes, indexReadback));
	}

	const finalCountryGeometries = countryGeometries.map((geometry, countryIndex) =>
		rebuildCountryGeometry(
			geometry,
			resources.countryLayouts[countryIndex],
			vertexReadback ?? sourceVertices,
			uvReadback ?? sourceUvs,
			indexReadback ?? sourceIndexes,
		),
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

function flattenUint32Geometry(
	geometries: readonly CountryRenderPreGeometry[],
	selector: (geometry: CountryRenderPreGeometry) => Uint32Array,
): Uint32Array {
	const totalLength = geometries.reduce((sum, geometry) => sum + selector(geometry).length, 0);
	const flattened = new Uint32Array(Math.max(totalLength, 1));
	let offset = 0;
	for (const geometry of geometries) {
		const segment = selector(geometry);
		flattened.set(segment, offset);
		offset += segment.length;
	}
	return flattened.subarray(0, totalLength);
}

function rebuildCountryGeometry(
	geometry: CountryRenderPreGeometry,
	layout: { vertexOffset: number; vertexLength: number; uvOffset: number; uvLength: number; indexOffset: number; indexLength: number },
	verticesSource: Float32Array,
	uvsSource: Float32Array,
	indexesSource: Uint32Array,
): CountryRenderPreGeometry {
	return {
		...geometry,
		vertices: new Float32Array(verticesSource.slice(layout.vertexOffset, layout.vertexOffset + layout.vertexLength)),
		uvs: new Float32Array(uvsSource.slice(layout.uvOffset, layout.uvOffset + layout.uvLength)),
		indexes: new Uint32Array(indexesSource.slice(layout.indexOffset, layout.indexOffset + layout.indexLength)),
	};
}
