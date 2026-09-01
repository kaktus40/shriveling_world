// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
// Deno contexts should use WebGpuRawConeEngine.computeStaticTown() instead.
import staticTownWebGpuShaderSource from '$lib/compute/kernels/static-town/webgpu.wgsl?raw';
import staticTownWebGl2MatricesFragSource from '$lib/compute/kernels/static-town/webgl2-matrices.frag?raw';
import type { PreparedDataset, PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import type { StaticTownPrecompute } from '$lib/domain/topology';
import { buildCurveInvariantAtlas, collectCurveInvariantEdges } from '$lib/domain/topology/curve-invariants/curve-invariant-atlas';
import { buildPairwiseTableFromMatrices } from '$lib/domain/topology/static-town/pair-metrics';
import {
	preparePairwiseTableWebGpu,
	runPairwiseTableWebGpu,
	runPairwiseTableWebGpuGpuResident,
	readbackPairwiseTableGpuBuffer,
	disposePairwiseTableWebGpu,
} from '$lib/compute/backends/pairwise-table-runtime';
import {
	buildCurveControlPointEdgePairs,
	prepareCurveControlPointsWebGpu,
	runCurveControlPointsWebGpu,
	disposeCurveControlPointsWebGpu,
	prepareCurveControlPointsWebGl2,
	runCurveControlPointsWebGl2,
	disposeCurveControlPointsWebGl2,
	prepareHeightKernelWebGpu,
	runHeightKernelWebGpu,
	disposeHeightKernelWebGpu,
} from '$lib/compute/backends/curve-control-points-runtime';
import {
	composeWebGl2FragmentShaderSource,
	createWebGl2FloatTexture2D,
	createWebGl2Program,
	createWebGl2VertexArray,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2FramebufferForTexture,
	readBackWebGl2Float32Texture,
	ensureWebGl2FloatRenderTargets,
	stripWebGl2VersionDirective,
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
} from '$lib/compute/webgl2/pass-utils';
import { getStaticTownMatrixFloatCount, STATIC_TOWN_WEBGPU_WORKGROUP_SIZE } from '$lib/compute/shared';
import { createStaticTownSelectionGpuRunner } from './static-town-selection-gpu';
import { createStaticTownSelectionWebGl2Runner } from './static-town-selection-webgl2';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';

const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
} as const;
const GPU_MAP_MODE_READ = 1;
const MAX_WEBGPU_WORKGROUPS_PER_DISPATCH = 65_535;
const STATIC_TOWN_EARTH_RADIUS_METERS = 6_371_000;

function createBuffer(device: GPUDevice, label: string, data: ArrayBuffer | ArrayBufferView<ArrayBufferLike>, usage: GPUBufferUsageFlags): GPUBuffer {
	const source = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
	const size = Math.max(4, Math.ceil(source.byteLength / 4) * 4);
	const buffer = device.createBuffer({ label, size, usage, mappedAtCreation: true });
	new Uint8Array(buffer.getMappedRange()).set(source);
	buffer.unmap();
	return buffer;
}

function createEmptyBuffer(device: GPUDevice, label: string, byteLength: number): GPUBuffer {
	return device.createBuffer({ label, size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST });
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const readback = device.createBuffer({ label: 'static-town-readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.destroy();
	return result;
}

export async function computeStaticTownPrecomputeWithWebGpu(
	engine: WebGPUEngine,
	preparedDataset: PreparedDataset,
	sectorCount: number,
	neighborLimit: number,
): Promise<StaticTownPrecompute> {
	console.log('[SNIFFER] staticTown WebGPU START, cities=', preparedDataset.cities.length);
	const device = (engine as WebGPUEngine & { _device: GPUDevice })._device;
	const cityCount = preparedDataset.cities.length;
	const cityLonLat = new Float32Array(cityCount * 2);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 2] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 2 + 1] = city.latitudeRadians;
	}

	const matrixFloats = getStaticTownMatrixFloatCount(cityCount);
	const cityLonLatBuffer = createBuffer(device, 'static-town-city-lon-lat', cityLonLat, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const radiusBits = new Uint32Array(new Float32Array([STATIC_TOWN_EARTH_RADIUS_METERS]).buffer)[0] ?? 0;
	const uniformBuffer = createBuffer(device, 'static-town-uniforms', new Uint32Array([cityCount, radiusBits, sectorCount, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const matrixBuffer = createEmptyBuffer(device, 'static-town-city-matrices', matrixFloats * Float32Array.BYTES_PER_ELEMENT);
	const shaderModule = device.createShaderModule({ label: 'static-town-runtime-webgpu', code: staticTownWebGpuShaderSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'static-town-runtime-webgpu', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroup = device.createBindGroup({
		label: 'static-town-runtime-webgpu',
		layout: pipeline.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: cityLonLatBuffer } },
			{ binding: 1, resource: { buffer: uniformBuffer } },
			{ binding: 2, resource: { buffer: matrixBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(cityCount / STATIC_TOWN_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchStride = dispatchX * STATIC_TOWN_WEBGPU_WORKGROUP_SIZE;
	device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, radiusBits, sectorCount, dispatchStride]));

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'static-town-runtime-webgpu' });
	pass.setPipeline(pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, 1, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	console.log('[SNIFFER] staticTown WebGPU: matrices dispatch submitted, waiting onSubmittedWorkDone...');
	await device.queue.onSubmittedWorkDone();
	console.log('[SNIFFER] staticTown WebGPU: matrices dispatch DONE');

	const gpuMatrices = new Float32Array(await readBuffer(device, matrixBuffer, matrixFloats * Float32Array.BYTES_PER_ELEMENT));
	for (const buffer of [cityLonLatBuffer, uniformBuffer, matrixBuffer]) {
		buffer.destroy();
	}

	console.log('[SNIFFER] staticTown WebGPU: pairwise table START (GPU-resident)');
	const pairwisePrepared = await preparePairwiseTableWebGpu(device);
	let pairwiseTable: Awaited<ReturnType<typeof runPairwiseTableWebGpu>> | undefined;
	let pairwiseGpuBuffer: Awaited<ReturnType<typeof runPairwiseTableWebGpuGpuResident>> | undefined;
	try {
		pairwiseGpuBuffer = await runPairwiseTableWebGpuGpuResident(device, pairwisePrepared, preparedDataset);
		pairwiseTable = await readbackPairwiseTableGpuBuffer(device, pairwiseGpuBuffer);
	} finally {
		disposePairwiseTableWebGpu(pairwisePrepared);
	}
	console.log('[SNIFFER] staticTown WebGPU: pairwise table DONE');

	const scientificDataset = (preparedDataset as PreparedDatasetWithTimeline).scientificDataset;
	let curveInvariantAtlas: ReturnType<typeof buildCurveInvariantAtlas> | undefined;
	if (scientificDataset) {
		const { originIndexes, destIndexes } = collectCurveInvariantEdges(preparedDataset, scientificDataset);
		if (originIndexes.length > 0) {
			console.log('[SNIFFER] staticTown WebGPU: curve control points START (GPU kernel)');
			const controlPrepared = await prepareCurveControlPointsWebGpu(device);
			let curveControlPointsEcef: Float32Array;
			try {
				curveControlPointsEcef = await runCurveControlPointsWebGpu(
					device,
					controlPrepared,
					gpuMatrices,
					buildCurveControlPointEdgePairs(originIndexes, destIndexes),
				);
			} finally {
				disposeCurveControlPointsWebGpu(controlPrepared);
			}
			console.log('[SNIFFER] staticTown WebGPU: curve control points DONE');

			// Create vmode buffer from transport network data
			const vmodeValues = originIndexes.map((originIdx, edgeIdx) => {
				const destIdx = destIndexes[edgeIdx];
				const edge = scientificDataset.transportNetwork.find(
					e => e.cityCodeOri === preparedDataset.cities[originIdx].code && 
						   e.cityCodeDes === preparedDataset.cities[destIdx].code
				);
				if (!edge) return 0;
				const mode = scientificDataset.transportModes.find(m => m.code === edge.transportModeCode);
				// Get speed for current year or default
				const speedRecord = mode?.speedTab.find(s => s.year === (preparedDataset as PreparedDatasetWithTimeline).timeline?.[0]) 
					?? mode?.speedTab[mode.speedTab.length - 1];
				return (speedRecord?.speedKPH ?? 800) * 1000.0 / 3600.0; // Convert to m/s
			});
			const vmodeBuffer = createBuffer(device, 'height-kernel-vmode', new Float32Array(vmodeValues), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);

			// Run height kernel to compute final control points with h
			console.log('[SNIFFER] staticTown WebGPU: height kernel START (GPU kernel)');
			const heightPrepared = await prepareHeightKernelWebGpu(device);
			let hBuffer: GPUBuffer;
			try {
				// Use average theta or per-edge theta from atlas
				const avgTheta = curveControlPointsEcef[16] ?? 0.5; // theta stored at offset 16 per edge
				hBuffer = await runHeightKernelWebGpu(
					device,
					heightPrepared,
					device.createBuffer({
						label: 'curve-controls-gpu',
						size: curveControlPointsEcef.byteLength,
						usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
						mappedAtCreation: true,
					}).then(buf => {
						new Float32Array(buf.getMappedRange()).set(curveControlPointsEcef);
						buf.unmap();
						return buf;
					}),
					vmodeBuffer,
					800 * 1000 / 3600, // Vmax in m/s (example: 800 km/h)
					avgTheta,
					originIndexes.length,
				);
			} finally {
				disposeHeightKernelWebGpu(heightPrepared);
				vmodeBuffer.destroy();
			}
			console.log('[SNIFFER] staticTown WebGPU: height kernel DONE');

			// Read back hBuffer and build atlas with elevated control points
			const hBufferData = new Float32Array(await readBuffer(device, hBuffer, originIndexes.length * 16 * Float32Array.BYTES_PER_ELEMENT));
			hBuffer.destroy();
			curveInvariantAtlas = buildCurveInvariantAtlas(pairwiseTable, preparedDataset, scientificDataset, gpuMatrices, hBufferData);
		} else {
			curveInvariantAtlas = buildCurveInvariantAtlas(pairwiseTable, preparedDataset, scientificDataset, gpuMatrices);
		}
	}

	console.log('[SNIFFER] staticTown WebGPU: selection START (GPU buffer)');
	const selectionRunner = await createStaticTownSelectionGpuRunner(device);
	let selection: Awaited<ReturnType<typeof selectionRunner.run>>;
	try {
		selection = pairwiseGpuBuffer
			? await selectionRunner.runWithGpuBuffer({ cityCount, sectorCount }, pairwiseGpuBuffer.buffer, neighborLimit)
			: await selectionRunner.run({ cityCount, sectorCount }, pairwiseTable!, neighborLimit);
		console.log('[SNIFFER] staticTown WebGPU: selection DONE');
		return {
			datasetKey: preparedDataset.datasetKey,
			cityCount,
			sectorCount,
			neighborLimit,
			cityNed2EcefMatrices: gpuMatrices,
			overlapCandidates: selection.overlapCandidates,
			overlapCandidateCounts: selection.overlapCandidateCounts,
			coneLengthMeters: selection.coneLengthMeters,
			pairwiseTable,
			curveInvariantAtlas,
		};
	} finally {
		selectionRunner.dispose();
		pairwiseGpuBuffer?.buffer.destroy();
	}
}

export function computeStaticTownPrecomputeWithWebGl2(
	gl: WebGL2RenderingContext,
	preparedDataset: PreparedDataset,
	sectorCount: number,
	neighborLimit: number,
): StaticTownPrecompute {
	console.log('[SNIFFER] staticTown WebGL2 START, cities=', preparedDataset.cities.length);
	ensureWebGl2FloatRenderTargets(gl);
	const cityCount = preparedDataset.cities.length;
	const cityLonLat = new Float32Array(cityCount * 4);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 4 + 0] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 4 + 1] = city.latitudeRadians;
	}
	const cityLonLatTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, 1, cityLonLat);
	const matrixRows = 4;
	const outputTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, matrixRows, new Float32Array(cityCount * matrixRows * 4));
	const framebuffer = createWebGl2FramebufferForTexture(gl, outputTexture);
	const program = createWebGl2Program(gl, WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE, composeWebGl2FragmentShaderSource(stripWebGl2VersionDirective(staticTownWebGl2MatricesFragSource)));
	const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
	const vertexArray = createWebGl2VertexArray(gl);

	gl.useProgram(program);
	const uniforms = gl.getUniformLocation(program, 'u_uniforms');
	const cityLonLatLocation = gl.getUniformLocation(program, 'u_cityLonLat');
	if (!uniforms || !cityLonLatLocation) throw new Error('WebGL2: missing static-town uniforms');
	gl.uniform4f(uniforms, cityCount, STATIC_TOWN_EARTH_RADIUS_METERS, sectorCount, matrixRows);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, cityLonLatTexture);
	gl.uniform1i(cityLonLatLocation, 0);

	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.viewport(0, 0, cityCount, matrixRows);
	gl.drawArrays(gl.TRIANGLES, 0, 6);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	console.log('[SNIFFER] staticTown WebGL2: matrices draw DONE');

	const gpuMatricesRowMajor = readBackWebGl2Float32Texture(gl, framebuffer, 0, cityCount, matrixRows);
	// Transpose row-major (all norths, then easts, etc.) to per-city layout
	// [north, east, down, summit] per city — matches WebGPU path and CPU reference convention.
	const gpuMatrices = new Float32Array(cityCount * matrixRows * 4);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const srcRowStride = cityCount * 4;
		const dstBase = cityIndex * 16;
		for (let row = 0; row < matrixRows; row += 1) {
			const srcBase = row * srcRowStride + cityIndex * 4;
			gpuMatrices[dstBase + row * 4] = gpuMatricesRowMajor[srcBase];
			gpuMatrices[dstBase + row * 4 + 1] = gpuMatricesRowMajor[srcBase + 1];
			gpuMatrices[dstBase + row * 4 + 2] = gpuMatricesRowMajor[srcBase + 2];
			gpuMatrices[dstBase + row * 4 + 3] = gpuMatricesRowMajor[srcBase + 3];
		}
	}

	gl.bindVertexArray(null);
	gl.deleteTexture(cityLonLatTexture);
	gl.deleteTexture(outputTexture);
	gl.deleteFramebuffer(framebuffer);
	gl.deleteBuffer(quadBuffer);
	gl.deleteVertexArray(vertexArray);
	gl.deleteProgram(program);

	console.log('[SNIFFER] staticTown WebGL2: pairwise table START (from ECEF matrices)');
	const pairwiseTable = buildPairwiseTableFromMatrices(gpuMatrices, cityCount);
	console.log('[SNIFFER] staticTown WebGL2: pairwise table DONE');

	const scientificDataset = (preparedDataset as PreparedDatasetWithTimeline).scientificDataset;
	let curveInvariantAtlas: ReturnType<typeof buildCurveInvariantAtlas> | undefined;
	if (scientificDataset) {
		const { originIndexes, destIndexes } = collectCurveInvariantEdges(preparedDataset, scientificDataset);
		if (originIndexes.length > 0) {
			console.log('[SNIFFER] staticTown WebGL2: curve control points START (GPU kernel)');
			const controlPrepared = prepareCurveControlPointsWebGl2(gl);
			let curveControlPointsEcef: Float32Array;
			try {
				curveControlPointsEcef = runCurveControlPointsWebGl2(
					gl,
					controlPrepared,
					gpuMatrices,
					buildCurveControlPointEdgePairs(originIndexes, destIndexes),
				);
			} finally {
				disposeCurveControlPointsWebGl2(controlPrepared);
			}
			console.log('[SNIFFER] staticTown WebGL2: curve control points DONE');
			curveInvariantAtlas = buildCurveInvariantAtlas(pairwiseTable, preparedDataset, scientificDataset, gpuMatrices, curveControlPointsEcef);
		} else {
			curveInvariantAtlas = buildCurveInvariantAtlas(pairwiseTable, preparedDataset, scientificDataset, gpuMatrices);
		}
	}

	console.log('[SNIFFER] staticTown WebGL2: selection START');
	const selectionRunner = createStaticTownSelectionWebGl2Runner(gl);
	try {
		const selection = selectionRunner.run({ cityCount, sectorCount }, pairwiseTable, neighborLimit);
		console.log('[SNIFFER] staticTown WebGL2: selection DONE, fallbackUsed=', selection.fallbackUsed);
		return {
			datasetKey: preparedDataset.datasetKey,
			cityCount,
			sectorCount,
			neighborLimit,
			cityNed2EcefMatrices: gpuMatrices,
			overlapCandidates: selection.overlapCandidates,
			overlapCandidateCounts: selection.overlapCandidateCounts,
			coneLengthMeters: selection.coneLengthMeters,
			fallbackUsed: selection.fallbackUsed,
			pairwiseTable,
			curveInvariantAtlas,
		};
	} finally {
		selectionRunner.dispose();
	}
}
