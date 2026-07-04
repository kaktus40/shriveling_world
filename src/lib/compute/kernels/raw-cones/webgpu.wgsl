const TWO_PI: f32 = 6.283185307179586;

struct RawConesUniforms {
	values: vec4<f32>,
	alpha_params: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> cities_dict: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read> city_links: array<vec2<f32>>;
@group(0) @binding(3) var<storage, read> uniforms: RawConesUniforms;
@group(0) @binding(4) var<storage, read_write> output_raw_rim_ecef: array<vec4<f32>>;

fn read_city_matrix(cityIndex: u32) -> mat4x4<f32> {
	let base = cityIndex * 4u;
	return mat4x4<f32>(
		city_matrices[base],
		city_matrices[base + 1u],
		city_matrices[base + 2u],
		city_matrices[base + 3u],
	);
}

fn interpolate_alpha(city_index: u32, azimuth: f32, road_alpha: f32, attenuation: f32) -> f32 {
	let range = cities_dict[city_index];
	let first = i32(range.x);
	let last = i32(range.y);

	if (first < 0 || last < first) {
		return road_alpha;
	}

	var inf: vec2<f32> = vec2<f32>(azimuth - TWO_PI, road_alpha);
	var sup: vec2<f32> = vec2<f32>(azimuth + TWO_PI, road_alpha);
	var delta_inf = TWO_PI;
	var delta_sup = TWO_PI;

	for (var i = first; i <= last; i += 1) {
		let link = city_links[u32(i)];
		let link_azimuth = link.x;
		let link_alpha = link.y;

		let inf_distance = (azimuth - link_azimuth) - TWO_PI * floor((azimuth - link_azimuth) / TWO_PI);
		if (inf_distance < delta_inf) {
			delta_inf = inf_distance;
			inf = vec2<f32>(azimuth - inf_distance, link_alpha);
		}
		let sup_distance = (link_azimuth - azimuth) - TWO_PI * floor((link_azimuth - azimuth) / TWO_PI);
		if (sup_distance < delta_sup) {
			delta_sup = sup_distance;
			sup = vec2<f32>(azimuth + sup_distance, link_alpha);
		}
	}

	if (delta_inf > attenuation) {
		inf = vec2<f32>(azimuth - attenuation, road_alpha);
	}
	if (delta_sup > attenuation) {
		sup = vec2<f32>(azimuth + attenuation, road_alpha);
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
	let road_alpha = uniforms.alpha_params.x;
	let attenuation_radians = uniforms.alpha_params.y;

	let alpha_radians = interpolate_alpha(city_index, azimuth_radians, road_alpha, attenuation_radians);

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
