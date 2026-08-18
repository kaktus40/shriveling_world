struct AtlasExtractionUniforms {
	values: vec4<u32>, // cityCount, totalEdges, dispatchStride, unused
}

@group(0) @binding(0) var<storage, read> pair_table: array<vec2<u32>>;
@group(0) @binding(1) var<storage, read> edge_pair_indexes: array<u32>;
@group(0) @binding(2) var<storage, read> uniforms: AtlasExtractionUniforms;
@group(0) @binding(3) var<storage, read_write> atlas_extracted: array<vec2<u32>>;

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let total_edges = uniforms.values.y;
	let dispatch_stride = uniforms.values.z;
	let edge_index = dispatch_stride * global_id.y + global_id.x;

	if (edge_index >= total_edges) {
		return;
	}

	let pair_index = edge_pair_indexes[edge_index];
	atlas_extracted[edge_index] = pair_table[pair_index];
}