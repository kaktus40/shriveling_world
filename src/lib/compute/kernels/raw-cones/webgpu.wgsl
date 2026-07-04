const PI: f32 = 3.141592653589793;
const TWO_PI: f32 = 6.283185307179586;

struct RawConesUniforms {
	values: vec4<f32>,
	alpha_params: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> city_link_azimuths: array<f32>;
@group(0) @binding(2) var<storage, read> city_link_alphas: array<f32>;
@group(0) @binding(3) var<storage, read> city_link_offsets: array<u32>;
@group(0) @binding(4) var<storage, read> city_link_counts: array<u32>;
@group(0) @binding(5) var<storage, read> city_base_alphas: array<f32>;
@group(0) @binding(6) var<storage, read> uniforms: RawConesUniforms;
@group(0) @binding(7) var<storage, read_write> output_raw_rim_ecef: array<vec4<f32>>;

fn read_city_matrix(cityIndex: u32) -> mat4x4<f32> {
	let base = cityIndex * 4u;
	return mat4x4<f32>(
		city_matrices[base],
		city_matrices[base + 1u],
		city_matrices[base + 2u],
		city_matrices[base + 3u],
	);
}

fn wrap_azimuth(a: f32) -> f32 {
	if (a < 0.0) {
		return a + TWO_PI;
	}
	if (a >= TWO_PI) {
		return a - TWO_PI;
	}
	return a;
}

fn angular_distance(a: f32, b: f32) -> f32 {
	let d = abs(a - b);
	return min(d, TWO_PI - d);
}

fn interpolate_alpha(city_index: u32, azimuth: f32, attenuation: f32) -> f32 {
	let road_alpha = city_base_alphas[city_index];
	let offset = city_link_offsets[city_index];
	let count = city_link_counts[city_index];

	if (count == 0u) {
		return road_alpha;
	}

	var inf: vec2<f32> = vec2<f32>(-TWO_PI, road_alpha);
	var sup: vec2<f32> = vec2<f32>(TWO_PI, road_alpha);
	var has_inf = false;
	var has_sup = false;

	for (var i = 0u; i < count; i += 1u) {
		let link_azimuth = wrap_azimuth(city_link_azimuths[offset + i]);
		let link_alpha = city_link_alphas[offset + i];

		let raw_diff = azimuth - link_azimuth;
		var diff_plus = raw_diff;
		if (diff_plus > PI) { diff_plus -= TWO_PI; }
		if (diff_plus < -PI) { diff_plus += TWO_PI; }

		if (diff_plus <= 0.0) {
			let dist = angular_distance(azimuth, link_azimuth);
			if (!has_inf || dist < angular_distance(azimuth, inf.x)) {
				inf = vec2<f32>(link_azimuth, link_alpha);
				has_inf = true;
			}
		}
		if (diff_plus >= 0.0) {
			let dist = angular_distance(azimuth, link_azimuth);
			if (!has_sup || dist < angular_distance(azimuth, sup.x)) {
				sup = vec2<f32>(link_azimuth, link_alpha);
				has_sup = true;
			}
		}
	}

	if (has_inf && angular_distance(azimuth, inf.x) > attenuation) {
		inf = vec2<f32>(azimuth - attenuation, road_alpha);
	}
	if (has_sup && angular_distance(azimuth, sup.x) > attenuation) {
		sup = vec2<f32>(azimuth + attenuation, road_alpha);
	}

	if (!has_inf && has_sup) {
		inf = vec2<f32>(sup.x - TWO_PI, road_alpha);
	}
	if (has_inf && !has_sup) {
		sup = vec2<f32>(inf.x + TWO_PI, road_alpha);
	}
	if (!has_inf && !has_sup) {
		return road_alpha;
	}

	let t = (azimuth - inf.x) / (sup.x - inf.x);
	let sm = smoothstep(0.0, 1.0, clamp(t, 0.0, 1.0));
	return inf.y + sm * (sup.y - inf.y);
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
	let cone_length_meters = uniforms.values.w;
	let attenuation_radians = uniforms.alpha_params.y;

	let alpha_radians = interpolate_alpha(city_index, azimuth_radians, attenuation_radians);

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