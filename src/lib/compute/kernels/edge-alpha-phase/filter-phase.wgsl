struct FilterUniforms {
	year_index: u32,
	total_edges: u32,
	city_count: u32,
	_pad: u32,
};

@group(0) @binding(0) var<uniform> uniforms: FilterUniforms;
@group(0) @binding(1) var<storage, read> phase_values: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read> edge_pair_indexes: array<u32>;
@group(0) @binding(3) var<storage, read_write> counter_buffer: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> city_link_ranges: array<u32>;
@group(0) @binding(5) var<storage, read_write> terrestrial_links: array<vec2<f32>>;

@compute @workgroup_size(64, 1, 1)
fn count_pass(@builtin(global_invocation_id) gid: vec3<u32>) {
	let edge_index = gid.x;
	if (edge_index >= uniforms.total_edges) { return; }

	let phase = phase_values[uniforms.year_index * uniforms.total_edges + edge_index];
	if (phase.y < 0.0) { return; }

	let origin = edge_pair_indexes[edge_index] / uniforms.city_count;
	atomicAdd(&counter_buffer[origin], 1u);
}

@compute @workgroup_size(1, 1, 1)
fn prefix_sum_pass() {
	var sum = 0u;
	for (var i = 0u; i < uniforms.city_count; i = i + 1u) {
		let count = atomicLoad(&counter_buffer[i]);
		city_link_ranges[i * 2u] = sum;
		city_link_ranges[i * 2u + 1u] = count;
		atomicStore(&counter_buffer[i], sum);
		sum = sum + count;
	}
}

@compute @workgroup_size(64, 1, 1)
fn scatter_pass(@builtin(global_invocation_id) gid: vec3<u32>) {
	let edge_index = gid.x;
	if (edge_index >= uniforms.total_edges) { return; }

	let phase = phase_values[uniforms.year_index * uniforms.total_edges + edge_index];
	if (phase.y < 0.0) { return; }

	let origin = edge_pair_indexes[edge_index] / uniforms.city_count;
	let write_pos = atomicAdd(&counter_buffer[origin], 1u);
	terrestrial_links[write_pos] = phase;
}
