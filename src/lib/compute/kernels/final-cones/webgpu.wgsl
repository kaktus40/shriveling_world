const PI: f32 = 3.141592653589793;
const TWO_PI: f32 = 6.283185307179586;

struct FinalConesUniforms {
	values: vec4<f32>,
	projection: vec4<f32>,
	projection_settings_start_a: vec4<f32>,
	projection_settings_start_b: vec4<f32>,
	projection_settings_end_a: vec4<f32>,
	projection_settings_end_b: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> t_cones: array<f32>;
@group(0) @binding(1) var<storage, read> raw_rim_ecef: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> uniforms: FinalConesUniforms;
@group(0) @binding(4) var<storage, read_write> output_geometry: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> output_uvs: array<f32>;

const ECEF_TO_APP_SCALE: f32 = 3.092569184552592e-7;

fn ecef_to_uv(x: f32, y: f32, z: f32) -> vec2<f32> {
	let radius = sqrt(x * x + y * y + z * z);
	if (radius <= 0.0) {
		return vec2<f32>(0.5, 0.5);
	}
	let longitude = atan2(-y, x);
	let latitude = asin(clamp(z / radius, -1.0, 1.0));
	return vec2<f32>(longitude / TWO_PI + 0.5, latitude / PI + 0.5);
}

fn read_city_summit(city_index: u32) -> vec3<f32> {
	let base = city_index * 4u;
	return city_matrices[base + 3u].xyz;
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let total_rays = u32(uniforms.values.x);
	if (global_id.x >= total_rays) {
		return;
	}

	let city_count = u32(uniforms.values.y);
	let azimuth_sample_count = u32(uniforms.values.z);
	let restriction_mode = u32(uniforms.values.w);

	let city_index = global_id.x / azimuth_sample_count;
	let sample_index = global_id.x % azimuth_sample_count;

	if (city_index >= city_count || sample_index >= azimuth_sample_count) {
		return;
	}

	let use_raw = restriction_mode == 0u || restriction_mode == 2u;
	let raw_rim = raw_rim_ecef[global_id.x].xyz;
	let summit = read_city_summit(city_index);
	var rim_ecef = raw_rim;
	if (!use_raw) {
		let direction = normalize(raw_rim - summit);
		rim_ecef = summit + direction * t_cones[global_id.x];
	}
	let scaled = rim_ecef * ECEF_TO_APP_SCALE;

	output_geometry[global_id.x] = vec4<f32>(scaled.xyz, 1.0);

	let rim_uv = ecef_to_uv(scaled.x, scaled.y, scaled.z);
	let uv_base = city_index * (azimuth_sample_count + 1u) * 2u + (sample_index + 1u) * 2u;
	output_uvs[uv_base] = rim_uv.x;
	output_uvs[uv_base + 1u] = rim_uv.y;

	if (sample_index == 0u) {
		let apex_uv = ecef_to_uv(summit.x, summit.y, summit.z);
		let apex_uv_base = city_index * (azimuth_sample_count + 1u) * 2u;
		output_uvs[apex_uv_base] = apex_uv.x;
		output_uvs[apex_uv_base + 1u] = apex_uv.y;
	}
}
