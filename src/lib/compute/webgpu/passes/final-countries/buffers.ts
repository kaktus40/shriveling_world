import type {
	FinalCountriesDispatchInput,
	FinalCountriesDispatchResources,
	FinalCountriesGeometryLayout,
	GpuBufferUsageFlags,
} from '../../buffers';

/** Creates the GPU allocations required by the final-country WGSL pass. */
export function createFinalCountriesDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: FinalCountriesDispatchInput,
): FinalCountriesDispatchResources {
	const { countryGeometries } = input;
	const layouts: FinalCountriesGeometryLayout[] = [];
	let vertexOffset = 0;
	let uvOffset = 0;
	let indexOffset = 0;
	let totalVertexFloats = 0;
	let totalUvFloats = 0;
	let totalIndexCount = 0;

	for (let countryIndex = 0; countryIndex < countryGeometries.length; countryIndex += 1) {
		const geometry = countryGeometries[countryIndex];
		layouts.push({
			countryIndex,
			vertexOffset,
			vertexLength: geometry.vertices.length,
			uvOffset,
			uvLength: geometry.uvs.length,
			indexOffset,
			indexLength: geometry.indexes.length,
		});
		vertexOffset += geometry.vertices.length;
		uvOffset += geometry.uvs.length;
		indexOffset += geometry.indexes.length;
		totalVertexFloats += geometry.vertices.length;
		totalUvFloats += geometry.uvs.length;
		totalIndexCount += geometry.indexes.length;
	}

	const inputVertices = flattenFloat32Geometry(countryGeometries.map((geometry) => geometry.vertices), totalVertexFloats);
	const inputUvs = flattenFloat32Geometry(countryGeometries.map((geometry) => geometry.uvs), totalUvFloats);
	const inputIndices = flattenUint32Geometry(countryGeometries.map((geometry) => geometry.indexes), totalIndexCount);

	const inputVerticesBuffer = device.createBuffer({
		size: Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const inputUvsBuffer = device.createBuffer({
		size: Math.max(inputUvs.byteLength, Float32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const inputIndicesBuffer = device.createBuffer({
		size: Math.max(inputIndices.byteLength, Uint32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const uniformBuffer = device.createBuffer({
		size: 16,
		usage: usage.UNIFORM | usage.COPY_DST,
	});
	const outputVerticesBuffer = device.createBuffer({
		size: Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_SRC,
	});
	const outputUvsBuffer = device.createBuffer({
		size: Math.max(inputUvs.byteLength, Float32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_SRC,
	});
	const outputIndicesBuffer = device.createBuffer({
		size: Math.max(inputIndices.byteLength, Uint32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_SRC,
	});

	device.queue.writeBuffer(inputVerticesBuffer, 0, inputVertices);
	device.queue.writeBuffer(inputUvsBuffer, 0, inputUvs);
	device.queue.writeBuffer(inputIndicesBuffer, 0, inputIndices);
	device.queue.writeBuffer(
		uniformBuffer,
		0,
		new Uint32Array([totalVertexFloats, totalUvFloats, totalIndexCount, countryGeometries.length]),
	);

	return {
		inputVertices: {
			buffer: inputVerticesBuffer,
			contract: {
				name: 'finalCountryInputVertices',
				elementType: 'float32',
				strideBytes: Float32Array.BYTES_PER_ELEMENT,
				count: inputVertices.length,
				notes: ['Flattened vertex scalars for the final-country GPU copy pass'],
			},
		},
		inputUvs: {
			buffer: inputUvsBuffer,
			contract: {
				name: 'finalCountryInputUvs',
				elementType: 'float32',
				strideBytes: Float32Array.BYTES_PER_ELEMENT,
				count: inputUvs.length,
				notes: ['Flattened UV scalars for the final-country GPU copy pass'],
			},
		},
		inputIndices: {
			buffer: inputIndicesBuffer,
			contract: {
				name: 'finalCountryInputIndices',
				elementType: 'uint32',
				strideBytes: Uint32Array.BYTES_PER_ELEMENT,
				count: inputIndices.length,
				notes: ['Flattened triangle index scalars for the final-country GPU copy pass'],
			},
		},
		uniform: {
			buffer: uniformBuffer,
			contract: {
				name: 'finalCountriesUniforms',
				elementType: 'uint32',
				strideBytes: 4 * Uint32Array.BYTES_PER_ELEMENT,
				count: 1,
				notes: ['[vertexFloatCount, uvFloatCount, indexCount, countryCount]'],
			},
		},
		outputVertices: {
			buffer: outputVerticesBuffer,
			contract: {
				name: 'finalCountryOutputVertices',
				elementType: 'float32',
				strideBytes: Float32Array.BYTES_PER_ELEMENT,
				count: inputVertices.length,
				notes: ['GPU output vertices mirrored from the prepared country geometry'],
			},
		},
		outputUvs: {
			buffer: outputUvsBuffer,
			contract: {
				name: 'finalCountryOutputUvs',
				elementType: 'float32',
				strideBytes: Float32Array.BYTES_PER_ELEMENT,
				count: inputUvs.length,
				notes: ['GPU output UV scalars mirrored from the prepared country geometry'],
			},
		},
		outputIndices: {
			buffer: outputIndicesBuffer,
			contract: {
				name: 'finalCountryOutputIndices',
				elementType: 'uint32',
				strideBytes: Uint32Array.BYTES_PER_ELEMENT,
				count: inputIndices.length,
				notes: ['GPU output triangle indices mirrored from the prepared country geometry'],
			},
		},
		countryLayouts: layouts,
	};
}

function flattenFloat32Geometry(segments: readonly Float32Array[], totalLength: number): Float32Array {
	const result = new Float32Array(Math.max(totalLength, 1));
	let offset = 0;
	for (const segment of segments) {
		result.set(segment, offset);
		offset += segment.length;
	}
	return result.subarray(0, totalLength);
}

function flattenUint32Geometry(segments: readonly Uint32Array[], totalLength: number): Uint32Array {
	const result = new Uint32Array(Math.max(totalLength, 1));
	let offset = 0;
	for (const segment of segments) {
		result.set(segment, offset);
		offset += segment.length;
	}
	return result.subarray(0, totalLength);
}
