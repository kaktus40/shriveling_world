struct CurveUniforms {
	values: vec4<f32>,
	projection: vec4<f32>,
	projection_settings_start_a: vec4<f32>,
	projection_settings_start_b: vec4<f32>,
	projection_settings_end_a: vec4<f32>,
	projection_settings_end_b: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> curve_controls: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> uniforms: CurveUniforms;
@group(0) @binding(2) var<storage, read> speed_ratio: array<f32>;
@group(0) @binding(3) var<storage, read_write> output_positions: array<vec4<f32>>;

fn read_point(edge_index: u32, point_offset: u32) -> vec3<f32> {
	let base = edge_index * 4u + point_offset;
	return curve_controls[base].xyz;
}

fn cubic_bezier(a: vec3<f32>, p: vec3<f32>, q: vec3<f32>, b: vec3<f32>, t: f32) -> vec3<f32> {
	let u = 1.0 - t;
	return (u * u * u) * a + (3.0 * u * u * t) * p + (3.0 * u * t * t) * q + (t * t * t) * b;
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let total_samples = u32(uniforms.values.x);
	if (global_id.x >= total_samples) {
		return;
	}

	let curve_count = u32(uniforms.values.y);
	let points_per_curve = u32(uniforms.values.z);
	let edge_index = global_id.x / points_per_curve;
	let sample_index = global_id.x % points_per_curve;
	if (edge_index >= curve_count || points_per_curve == 0u) {
		return;
	}

	let t = select(0.0, f32(sample_index) / f32(points_per_curve - 1u), points_per_curve > 1u);
	let road_alpha = uniforms.values.w;
	let road_factor = clamp(road_alpha / 1.57079632679, 0.0, 1.0);
	let effective_speed_ratio = select(1.0, speed_ratio[edge_index], edge_index < arrayLength(&speed_ratio));
	let a = read_point(edge_index, 0u);
	let p = read_point(edge_index, 1u);
	let q = read_point(edge_index, 2u);
	let b = read_point(edge_index, 3u);
	let curve = cubic_bezier(a, p, q, b, t);
	let geographic = ecef_to_geographic(curve, 6371000.0);
	let projected = project_display(
		geographic,
		uniforms.projection.w,
		6371000.0,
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
	let output_index = global_id.x;
	output_positions[output_index] = vec4<f32>(projected * (1.0 + (effective_speed_ratio - 1.0) * road_factor), 1.0);
}
