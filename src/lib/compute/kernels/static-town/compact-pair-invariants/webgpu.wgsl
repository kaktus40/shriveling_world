struct CompactPairInvariantsUniforms {
	values: vec4<u32>, // cityCount, neighborLimit, reserved0, reserved1
}

@group(0) @binding(0) var<storage, read> full_pair_invariants: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> overlap_candidates: array<u32>;
@group(0) @binding(2) var<storage, read> overlap_candidate_counts: array<u32>;
@group(0) @binding(3) var<storage, read_write> compact_pair_invariants: array<vec2<f32>>;
@group(0) @binding(4) var<storage, read> uniforms: CompactPairInvariantsUniforms;

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let city_count = uniforms.values.x;
	let neighbor_limit = uniforms.values.y;
	let index = global_id.x;
	let pair_count = city_count * neighbor_limit;
	if (index >= pair_count) {
		return;
	}

	let city_index = index / neighbor_limit;
	let candidate_index = index % neighbor_limit;
	let candidate_count = overlap_candidate_counts[city_index];
	if (candidate_index >= candidate_count) {
		return;
	}

	let neighbor_index = overlap_candidates[index];
	if (neighbor_index >= city_count) {
		return;
	}

	let source_index = city_index * city_count + neighbor_index;
	let source = full_pair_invariants[source_index];
	compact_pair_invariants[index] = vec2<f32>(source.x, source.y);
}
