struct FinalCountriesUniforms {
	values: vec4<f32>,
	projection: vec4<f32>,
	projection_settings_start_a: vec4<f32>,
	projection_settings_start_b: vec4<f32>,
	projection_settings_end_a: vec4<f32>,
	projection_settings_end_b: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> input_vertices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> uniforms: FinalCountriesUniforms;
@group(0) @binding(2) var<storage, read_write> output_vertices: array<f32>;

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let vertex_index = global_id.x;
	let vertex_count = u32(uniforms.values.x);
	if (vertex_index >= vertex_count) {
		return;
	}

	let geographic_input = input_vertices[vertex_index];
	let height_meters = select(0.0, -uniforms.values.z, geographic_input.w > 0.5);
	let geographic = vec3<f32>(
		geographic_input.x,
		geographic_input.y,
		height_meters,
	);
	let base = vertex_index * 3u;
	let projected = project_display(
		geographic,
		uniforms.values.w,
		uniforms.values.y,
		uniforms.projection_settings_start_a.xyz,
		uniforms.projection_settings_start_a.w,
		uniforms.projection_settings_start_b.x,
		uniforms.projection_settings_start_b.y,
		uniforms.projection_settings_end_a.xyz,
		uniforms.projection_settings_end_a.w,
		uniforms.projection_settings_end_b.x,
		uniforms.projection_settings_end_b.y,
		i32(uniforms.projection.x),
		i32(uniforms.projection.y),
		uniforms.projection.z,
	);
	output_vertices[base] = projected.x;
	output_vertices[base + 1u] = projected.y;
	output_vertices[base + 2u] = projected.z;
}
