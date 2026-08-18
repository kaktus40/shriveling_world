struct NeighborExtractionUniforms {
	values: vec4<u32>, // cityCount, sectorCount, depthLimit, dispatchStride
}

@group(0) @binding(0) var<storage, read> pair_table: array<vec2<u32>>;
@group(0) @binding(1) var<storage, read> uniforms: NeighborExtractionUniforms;
@group(0) @binding(2) var<storage, read_write> sector_overlap_candidates: array<u32>;
@group(0) @binding(3) var<storage, read_write> sector_overlap_candidate_counts: array<u32>;
@group(0) @binding(4) var<storage, read_write> max_distance_bits: atomic<u32>;

const MAX_SECTORS: u32 = 36u;
const MAX_DEPTH: u32 = 34u;
const AZIMUTH_CELL_COUNT: u32 = 36000u;
const UNUSED_INDEX: u32 = 4294967295u;

fn lessCandidate(leftDistance: f32, leftDestination: u32, rightDistance: f32, rightDestination: u32) -> bool {
	return leftDistance < rightDistance || (leftDistance == rightDistance && leftDestination < rightDestination);
}

fn sectorOfAzimuthBits(azimuthBits: u32, sectorCount: u32) -> u32 {
	return min(sectorCount - 1u, (azimuthBits * sectorCount) / AZIMUTH_CELL_COUNT);
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) globalId: vec3<u32>, @builtin(workgroup_id) workgroupId: vec3<u32>, @builtin(local_invocation_id) localId: vec3<u32>) {
	let originCityIndex = workgroupId.x * 64u + localId.x;
	if (originCityIndex >= uniforms.values.x) {
		return;
	}

	let cityCount = uniforms.values.x;
	let sectorCount = min(uniforms.values.y, MAX_SECTORS);
	let depthLimit = min(uniforms.values.z, MAX_DEPTH);
	let sectorIndex = workgroupId.y;
	if (sectorCount == 0u || depthLimit == 0u || sectorIndex >= sectorCount) {
		return;
	}

	var bestDistances: array<f32, MAX_DEPTH>;
	var bestDestinations: array<u32, MAX_DEPTH>;
	var candidateCount = 0u;
	for (var depth = 0u; depth < depthLimit; depth += 1u) {
		bestDistances[depth] = 1e30;
		bestDestinations[depth] = UNUSED_INDEX;
	}

	for (var destinationCityIndex = 0u; destinationCityIndex < cityCount; destinationCityIndex += 1u) {
		if (destinationCityIndex == originCityIndex) {
			continue;
		}
		let pair = pair_table[originCityIndex * cityCount + destinationCityIndex];
		let destinationSector = sectorOfAzimuthBits(pair.x, sectorCount);
		if (destinationSector != sectorIndex) {
			continue;
		}
		let distance = bitcast<f32>(pair.y);
		// Each (origin, destination) pair is visited by exactly one sector workgroup,
		// so a plain atomicMax here yields the true pairwise maximum distance.
		atomicMax(&max_distance_bits, bitcast<u32>(distance));
		if (candidateCount < depthLimit) {
			bestDistances[candidateCount] = distance;
			bestDestinations[candidateCount] = destinationCityIndex;
			candidateCount += 1u;
			var insertIndex = candidateCount - 1u;
			loop {
				if (insertIndex == 0u) { break; }
				let previous = insertIndex - 1u;
				if (lessCandidate(bestDistances[insertIndex], bestDestinations[insertIndex], bestDistances[previous], bestDestinations[previous])) {
					let tmpDistance = bestDistances[previous];
					let tmpDestination = bestDestinations[previous];
					bestDistances[previous] = bestDistances[insertIndex];
					bestDestinations[previous] = bestDestinations[insertIndex];
					bestDistances[insertIndex] = tmpDistance;
					bestDestinations[insertIndex] = tmpDestination;
					insertIndex = previous;
				} else {
					break;
				}
			}
		} else {
			let last = depthLimit - 1u;
			if (lessCandidate(distance, destinationCityIndex, bestDistances[last], bestDestinations[last])) {
				bestDistances[last] = distance;
				bestDestinations[last] = destinationCityIndex;
				var insertIndex = last;
				loop {
					if (insertIndex == 0u) { break; }
					let previous = insertIndex - 1u;
					if (lessCandidate(bestDistances[insertIndex], bestDestinations[insertIndex], bestDistances[previous], bestDestinations[previous])) {
						let tmpDistance = bestDistances[previous];
						let tmpDestination = bestDestinations[previous];
						bestDistances[previous] = bestDistances[insertIndex];
						bestDestinations[previous] = bestDestinations[insertIndex];
						bestDistances[insertIndex] = tmpDistance;
						bestDestinations[insertIndex] = tmpDestination;
						insertIndex = previous;
					} else {
						break;
					}
				}
			}
		}
	}

	let writeBase = (sectorIndex * cityCount + originCityIndex) * depthLimit;
	let countBase = sectorIndex * cityCount + originCityIndex;
	for (var depth = 0u; depth < candidateCount; depth += 1u) {
		sector_overlap_candidates[writeBase + depth] = bestDestinations[depth];
	}
	sector_overlap_candidate_counts[countBase] = candidateCount;
}