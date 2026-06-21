struct FinalCountriesUniforms {
	values: vec4<f32>,
	projection: vec4<f32>,
	projection_settings_a: vec4<f32>,
	projection_settings_b: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> input_vertices: array<f32>;
@group(0) @binding(1) var<uniform> uniforms: FinalCountriesUniforms;
@group(0) @binding(2) var<storage, read_write> output_vertices: array<f32>;

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let vertex_index = global_id.x;
	let vertex_count = u32(uniforms.values.x);
	if (vertex_index >= vertex_count) {
		return;
	}

	let base = vertex_index * 3u;
	let geographic = vec3<f32>(
		input_vertices[base],
		input_vertices[base + 1u],
		input_vertices[base + 2u],
	);
	let projected = project_display(
		geographic,
		uniforms.values.w,
		uniforms.values.y,
		uniforms.projection_settings_a.xyz,
		uniforms.projection_settings_a.w,
		uniforms.projection_settings_b.x,
		i32(uniforms.projection.x),
		i32(uniforms.projection.y),
		uniforms.projection.z,
		uniforms.projection_settings_b.y,
	);
	output_vertices[base] = projected.x;
	output_vertices[base + 1u] = projected.y;
	output_vertices[base + 2u] = projected.z;
}
