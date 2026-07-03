const PI: f32 = 3.141592653589793;
const TWO_PI: f32 = 6.283185307179586;

struct RawConesUniforms {
	values: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> road_alpha_radians: array<f32>;
@group(0) @binding(2) var<storage, read> uniforms: RawConesUniforms;
@group(0) @binding(3) var<storage, read_write> output_raw_rim_ecef: array<vec4<f32>>;

fn read_city_matrix(cityIndex: u32) -> mat4x4<f32> {
	let base = cityIndex * 4u;
	return mat4x4<f32>(
		city_matrices[base],
		city_matrices[base + 1u],
		city_matrices[base + 2u],
		city_matrices[base + 3u],
	);
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let total_rays = u32(uniforms.values.x);
	if (global_id.x >= total_rays) {
		return;
	}

	let azimuth_sample_count = u32(uniforms.values.z);
	let city_index = global_id.x / azimuth_sample_count;
	let sample_index = global_id.x % azimuth_sample_count;

	let azimuth_radians = (f32(sample_index) * TWO_PI) / f32(azimuth_sample_count);
	let alpha_radians = road_alpha_radians[city_index];
	let cone_length_meters = uniforms.values.w;

	let horizontal_length = cone_length_meters * cos(alpha_radians);
	let ned_direction = vec4<f32>(
		horizontal_length * cos(azimuth_radians),
		horizontal_length * sin(azimuth_radians),
		cone_length_meters * sin(alpha_radians),
		1.0,
	);

	let matrix = read_city_matrix(city_index);
	let rim_ecef = matrix * ned_direction;

	output_raw_rim_ecef[global_id.x] = rim_ecef;
}
