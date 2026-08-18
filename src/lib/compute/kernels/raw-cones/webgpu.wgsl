const TWO_PI: f32 = 6.283185307179586;

struct RawConeUniforms {
	values: vec4<f32>,
	cone_params: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> uniforms: RawConeUniforms;
@group(0) @binding(1) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> city_links: array<f32>;
@group(0) @binding(3) var<storage, read> city_link_ranges: array<u32>;
@group(0) @binding(4) var<storage, read_write> fused_cones: array<vec4<f32>>;

fn read_city_summit(city_index: u32) -> vec3<f32> {
	let base = city_index * 4u;
	return city_matrices[base + 3u].xyz;
}

fn positive_mod(value: f32, modulus: f32) -> f32 {
	var r = value % modulus;
	if (r < 0.0) {
		r = r + modulus;
	}
	return r;
}

fn normalize_angle_delta(angle: f32) -> f32 {
	var r = angle;
	if (r > 3.141592653589793) { r = r - TWO_PI; }
	if (r < -3.141592653589793) { r = r + TWO_PI; }
	return r;
}

fn smoothstep01(t: f32) -> f32 {
	return t * t * (3.0 - 2.0 * t);
}

fn get_raw_cone_azimuth_radians(sample_index: u32, azimuth_sample_count: u32) -> f32 {
	return f32(sample_index) * TWO_PI / f32(azimuth_sample_count);
}

fn build_raw_cone_local_ned_direction(
	azimuth_radians: f32,
	alpha_radians: f32,
	cone_length_meters: f32,
) -> vec3<f32> {
	let horizontal_length = cone_length_meters * cos(alpha_radians);
	return vec3<f32>(
		horizontal_length * cos(azimuth_radians),
		horizontal_length * sin(azimuth_radians),
		cone_length_meters * sin(alpha_radians),
	);
}

fn select_cone_alpha(city_index: u32, sample_index: u32, azimuth_radians: f32, road_alpha: f32, attenuation_radians: f32) -> f32 {
    let range_base = city_index * 2u;
    let link_offset = city_link_ranges[range_base];
    let link_count = city_link_ranges[range_base + 1u];
    if (link_count == 0u) {
        return road_alpha;
    }

    var inf_azimuth = azimuth_radians - TWO_PI;
    var inf_alpha = road_alpha;
    var sup_azimuth = azimuth_radians + TWO_PI;
    var sup_alpha = road_alpha;
    var delta_inf = TWO_PI;
    var delta_sup = TWO_PI;

    for (var k: u32 = 0u; k < link_count; k = k + 1u) {
        let link_index = link_offset + k;
        let link_azimuth = city_links[link_index * 2u];
        let link_alpha = city_links[link_index * 2u + 1u];

        let dist_behind = positive_mod(azimuth_radians - link_azimuth, TWO_PI);
        if (dist_behind < delta_inf) {
            delta_inf = dist_behind;
            inf_azimuth = azimuth_radians - dist_behind;
            inf_alpha = link_alpha;
        } else if (dist_behind == delta_inf) {
            inf_alpha = min(inf_alpha, link_alpha);
        }

        let dist_ahead = positive_mod(link_azimuth - azimuth_radians, TWO_PI);
        if (dist_ahead < delta_sup) {
            delta_sup = dist_ahead;
            sup_azimuth = azimuth_radians + dist_ahead;
            sup_alpha = link_alpha;
        } else if (dist_ahead == delta_sup) {
            sup_alpha = min(sup_alpha, link_alpha);
        }
    }

    if (delta_inf > attenuation_radians) {
        inf_azimuth = azimuth_radians - attenuation_radians;
        inf_alpha = road_alpha;
    }
    if (delta_sup > attenuation_radians) {
        sup_azimuth = azimuth_radians + attenuation_radians;
        sup_alpha = road_alpha;
    }

    let t = clamp((azimuth_radians - inf_azimuth) / max(sup_azimuth - inf_azimuth, 1e-6), 0.0, 1.0);
    return inf_alpha + smoothstep01(t) * (sup_alpha - inf_alpha);
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let total_rays = u32(uniforms.values.x);
	if (global_id.x >= total_rays) {
		return;
	}

	let city_count = u32(uniforms.values.y);
	let azimuth_sample_count = u32(uniforms.values.z);
	let road_alpha = uniforms.values.w;
	let cone_length_meters = uniforms.cone_params.x;
	let attenuation_radians = uniforms.cone_params.y;

	let city_index = global_id.x / azimuth_sample_count;
	let sample_index = global_id.x % azimuth_sample_count;
	if (city_index >= city_count || sample_index >= azimuth_sample_count) {
		return;
	}

	let azimuth_radians = get_raw_cone_azimuth_radians(sample_index, azimuth_sample_count);
	let alpha_radians = select_cone_alpha(city_index, sample_index, azimuth_radians, road_alpha, attenuation_radians);
	let local = build_raw_cone_local_ned_direction(azimuth_radians, alpha_radians, cone_length_meters);

	let matrix_base = city_index * 4u;
	let city_matrix_north = city_matrices[matrix_base + 0u].xyz;
	let city_matrix_east = city_matrices[matrix_base + 1u].xyz;
	let city_matrix_down = city_matrices[matrix_base + 2u].xyz;
	let city_summit = city_matrices[matrix_base + 3u].xyz;

	let raw_rim = city_matrix_north * local.x + city_matrix_east * local.y + city_matrix_down * local.z + city_summit;
	fused_cones[global_id.x] = vec4<f32>(raw_rim, 1.0);
}
