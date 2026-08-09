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

    let end_index = link_offset + link_count;
    var lower_index = link_offset;
    var upper_index = end_index;
    while (lower_index < upper_index) {
        let middle_index = (lower_index + upper_index) / 2u;
        if (city_links[middle_index * 2u] < azimuth_radians) {
            lower_index = middle_index + 1u;
        } else {
            upper_index = middle_index;
        }
    }

    var next_link_index: u32;
    if (lower_index < end_index) {
        next_link_index = lower_index;
    } else {
        next_link_index = link_offset;
    }
    var prev_link_index: u32;
    if (lower_index > link_offset) {
        prev_link_index = lower_index - 1u;
    } else {
        prev_link_index = end_index - 1u;
    }
    if (city_links[next_link_index * 2u] == azimuth_radians) {
        prev_link_index = next_link_index;
    } else {
        while (prev_link_index > link_offset
            && city_links[prev_link_index * 2u] == city_links[(prev_link_index - 1u) * 2u]) {
            prev_link_index -= 1u;
        }
    }

    let prev_azimuth = city_links[prev_link_index * 2u];
    let prev_alpha = city_links[prev_link_index * 2u + 1u];
    let next_azimuth = city_links[next_link_index * 2u];
    let next_alpha = city_links[next_link_index * 2u + 1u];

    var inf_azimuth = azimuth_radians - TWO_PI;
    var inf_alpha = prev_alpha;
    var sup_azimuth = azimuth_radians + TWO_PI;
    var sup_alpha = next_alpha;
    var delta_inf = TWO_PI;
    var delta_sup = TWO_PI;

    let prev_distance = positive_mod(azimuth_radians - prev_azimuth, TWO_PI);
    if (prev_distance < delta_inf) {
        delta_inf = prev_distance;
        inf_azimuth = azimuth_radians - prev_distance;
        inf_alpha = prev_alpha;
    }

    let next_distance = positive_mod(next_azimuth - azimuth_radians, TWO_PI);
    if (next_distance < delta_sup) {
        delta_sup = next_distance;
        sup_azimuth = azimuth_radians + next_distance;
        sup_alpha = next_alpha;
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
