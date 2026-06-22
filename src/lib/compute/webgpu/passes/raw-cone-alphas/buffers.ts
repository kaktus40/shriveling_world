import type {
	GpuBufferUsageFlags,
	RawConeAlphaDispatchInput,
	RawConeAlphaDispatchResources,
} from '../../buffers';
import { createAndWriteWebGpuBuffer, createComputeGpuBufferContract } from '../../../gpu';
import { getOrCreateGpuDoubleBuffer } from '../../../runtime/double-buffer';

/** Creates the GPU allocations required by the raw-cone alpha WGSL pass. */
export function createRawConeAlphaDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: RawConeAlphaDispatchInput,
): RawConeAlphaDispatchResources {
	const cityLinkOffsetsBuffer = createAndWriteWebGpuBuffer(device, input.cityLinkOffsets.byteLength, usage.STORAGE | usage.COPY_DST, input.cityLinkOffsets);
	const cityLinkCountsBuffer = createAndWriteWebGpuBuffer(device, input.cityLinkCounts.byteLength, usage.STORAGE | usage.COPY_DST, input.cityLinkCounts);
	const cityLinkAzimuthBuffer = createAndWriteWebGpuBuffer(device, input.cityLinkAzimuthRadians.byteLength, usage.STORAGE | usage.COPY_DST, input.cityLinkAzimuthRadians);
	const cityLinkAlphaBuffer = createAndWriteWebGpuBuffer(device, input.cityLinkAlphaRadians.byteLength, usage.STORAGE | usage.COPY_DST, input.cityLinkAlphaRadians);
	const cityFastestTerrestrialAlphaBuffer = createAndWriteWebGpuBuffer(device, input.cityFastestTerrestrialAlphaRadians.byteLength, usage.STORAGE | usage.COPY_DST, input.cityFastestTerrestrialAlphaRadians);
	const uniformBuffer = createAndWriteWebGpuBuffer(
		device,
		16,
		usage.UNIFORM | usage.COPY_DST,
		new Float32Array([
			input.roadAlphaRadians,
			input.attenuationRadians,
			shapeToCode(input.shape),
			input.azimuthSampleCount,
		]),
	);
	// allocate double-buffered output for coneAlphaRadians
	const coneAlphaSize = input.cityCount * input.azimuthSampleCount * Float32Array.BYTES_PER_ELEMENT;
	const coneAlphaSet = getOrCreateGpuDoubleBuffer(device, 'raw-cone-alphas:coneAlphaRadians', coneAlphaSize, usage.STORAGE | usage.COPY_SRC | usage.COPY_DST);
	const outputBuffer = coneAlphaSet.back;

	return {
		cityLinkOffsets: {
			buffer: cityLinkOffsetsBuffer,
			contract: createComputeGpuBufferContract('cityLinkOffsets', input.cityCount, 'uint32', Uint32Array.BYTES_PER_ELEMENT, {
				notes: ['First compact link offset for every city'],
			}),
		},
		cityLinkCounts: {
			buffer: cityLinkCountsBuffer,
			contract: createComputeGpuBufferContract('cityLinkCounts', input.cityCount, 'uint32', Uint32Array.BYTES_PER_ELEMENT, {
				notes: ['Number of compact links retained for every city'],
			}),
		},
		cityLinkAzimuthRadians: {
			buffer: cityLinkAzimuthBuffer,
			contract: createComputeGpuBufferContract('cityLinkAzimuthRadians', input.cityLinkAzimuthRadians.length, 'float32', Float32Array.BYTES_PER_ELEMENT, {
				angularUnit: 'radians',
				notes: ['Forward azimuth of each compact link'],
			}),
		},
		cityLinkAlphaRadians: {
			buffer: cityLinkAlphaBuffer,
			contract: createComputeGpuBufferContract('cityLinkAlphaRadians', input.cityLinkAlphaRadians.length, 'float32', Float32Array.BYTES_PER_ELEMENT, {
				angularUnit: 'radians',
				notes: ['Selected terrestrial alpha of each compact link'],
			}),
		},
		cityFastestTerrestrialAlphaRadians: {
			buffer: cityFastestTerrestrialAlphaBuffer,
			contract: createComputeGpuBufferContract('cityFastestTerrestrialAlphaRadians', input.cityCount, 'float32', Float32Array.BYTES_PER_ELEMENT, {
				angularUnit: 'radians',
				notes: ['Minimum terrestrial alpha per city'],
			}),
		},
		uniform: {
			buffer: uniformBuffer,
			contract: createComputeGpuBufferContract('rawConeAlphaUniforms', 1, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
				angularUnit: 'radians',
				linearUnit: 'meters',
				notes: ['[roadAlphaRadians, attenuationRadians, shapeCode, azimuthSampleCount]'],
			}),
		},
		coneAlphaRadians: {
			buffer: outputBuffer,
			contract: createComputeGpuBufferContract('coneAlphaRadians', input.cityCount * input.azimuthSampleCount, 'float32', Float32Array.BYTES_PER_ELEMENT, {
				angularUnit: 'radians',
				notes: ['Selected alpha per city and azimuth sample'],
			}),
		},
	};
}

function shapeToCode(shape: RawConeAlphaDispatchInput['shape']): number {
	if (shape === 'road') {
		return 0;
	}
	if (shape === 'fastest-terrestrial') {
		return 1;
	}
	return 2;
}
