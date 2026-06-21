struct FinalCountriesUniforms {
	counts: vec4<u32>, // vertexFloatCount, uvFloatCount, indexCount, countryCount
}

@group(0) @binding(0) var<storage, read> input_vertices: array<f32>;
@group(0) @binding(1) var<storage, read> input_uvs: array<f32>;
@group(0) @binding(2) var<storage, read> input_indices: array<u32>;
@group(0) @binding(3) var<uniform> uniforms: FinalCountriesUniforms;
@group(0) @binding(4) var<storage, read_write> output_vertices: array<f32>;
@group(0) @binding(5) var<storage, read_write> output_uvs: array<f32>;
@group(0) @binding(6) var<storage, read_write> output_indices: array<u32>;

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let index = global_id.x;
	if (index < uniforms.counts.x) {
		output_vertices[index] = input_vertices[index];
	}
	if (index < uniforms.counts.y) {
		output_uvs[index] = input_uvs[index];
	}
	if (index < uniforms.counts.z) {
		output_indices[index] = input_indices[index];
	}
}
