import type {
	FinalCountriesDispatchInput,
	FinalCountriesDispatchResources,
	GpuBufferAllocation,
	GpuBufferUsageFlags,
} from '../../buffers';
import type { CountryRenderPreGeometry } from '../../../../domain/geojson';

/** Creates the GPU allocations required by the final-country WGSL pass. */
export function createFinalCountriesDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: FinalCountriesDispatchInput,
): FinalCountriesDispatchResources {
	const countryGeometries = input.countryGeometries;

	const inputVertices = flattenCountryVertices(countryGeometries);
	const inputVerticesBuffer = device.createBuffer({
		size: Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const uniformBuffer = device.createBuffer({
		size: 64,
		usage: usage.UNIFORM | usage.COPY_DST,
	});
	const outputVerticesBuffer = device.createBuffer({
		size: Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_SRC,
	});

	device.queue.writeBuffer(inputVerticesBuffer, 0, inputVertices);
	device.queue.writeBuffer(
		uniformBuffer,
		0,
		new Float32Array([
			inputVertices.length / 3,
			input.projectionEarthRadiusMeters,
			countryGeometries.length,
			input.projectionGlobeRadius,
		]),
	);
	device.queue.writeBuffer(
		uniformBuffer,
		16,
		new Float32Array([
			input.projectionInit,
			input.projectionEnd,
			input.projectionPercent,
			input.projectionGlobeRadius,
		]),
	);
	device.queue.writeBuffer(
		uniformBuffer,
		32,
		new Float32Array([
			input.projectionReferenceLongitudeRadians,
			input.projectionReferenceLatitudeRadians,
			input.projectionReferenceHeightMeters,
			input.projectionZCoefficient,
		]),
	);
	device.queue.writeBuffer(
		uniformBuffer,
		48,
		new Float32Array([
			input.projectionStandardParallel1Radians,
			input.projectionStandardParallel2Radians,
			0,
			0,
		]),
	);

	return {
		inputVertices: bufferAllocation(inputVerticesBuffer, 'finalCountryInputVertices', inputVertices.length, 'Flattened geographic vertex scalars for the final-country GPU projection pass'),
		uniform: bufferAllocation(
			uniformBuffer,
			'finalCountriesUniforms',
			1,
			'[vertexCount, earthRadiusMeters, countryCount, globeRadius] for final country geometry emission',
			{ elementType: 'float32', strideBytes: 64 },
		),
		outputVertices: bufferAllocation(outputVerticesBuffer, 'finalCountryOutputVertices', inputVertices.length, 'GPU output vertices projected into display space'),
	};
}

function flattenCountryVertices(geometries: readonly CountryRenderPreGeometry[]): Float32Array {
	const totalLength = geometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	const flattened = new Float32Array(Math.max(totalLength, 1));
	let offset = 0;
	for (const geometry of geometries) {
		flattened.set(geometry.vertices, offset);
		offset += geometry.vertices.length;
	}
	return flattened.subarray(0, totalLength);
}

function bufferAllocation(
	buffer: GPUBuffer,
	name: string,
	count: number,
	notes: string,
	overrides: Partial<Pick<GpuBufferAllocation['contract'], 'elementType' | 'strideBytes'>> = {},
): GpuBufferAllocation {
	return {
		buffer,
		contract: {
			name,
			elementType: overrides.elementType ?? 'float32',
			strideBytes: overrides.strideBytes ?? Float32Array.BYTES_PER_ELEMENT,
			count,
			notes: [notes],
		},
	};
}
