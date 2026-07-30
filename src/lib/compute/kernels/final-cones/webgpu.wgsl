// Combined raw+final cone shader (T3)
// Consumes rawConeRimEcef (from T2 dispatchRawCones), tPays (from T1),
// tCones (from T2 dispatchConeIntersections), applies the restriction
// effective, projects via project_display_from_ecef and outputs positions + UVs.
//
// The shared projection functions (PI, project_display_from_ecef, etc.)
// are prepended by the backend from shared/projection/webgpu.wgsl.

const TWO_PI: f32 = 6.283185307179586;

struct CombinedRawFinalUniforms {
	values: vec4<f32>,
	cone_params: vec4<f32>,
	projection: vec4<f32>,
	projection_settings_start_a: vec4<f32>,
	projection_settings_start_b: vec4<f32>,
	projection_settings_end_a: vec4<f32>,
	projection_settings_end_b: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> uniforms: CombinedRawFinalUniforms;
@group(0) @binding(1) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> raw_rim_ecef: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> t_pays: array<f32>;
@group(0) @binding(4) var<storage, read> t_cones: array<f32>;
@group(0) @binding(5) var<storage, read_write> output_geometry: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> output_uvs: array<f32>;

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

	let cone_length_meters = uniforms.cone_params.x;
	let user_scale = uniforms.cone_params.y;
	let earth_radius = uniforms.cone_params.z;

	// (a) Read raw rim and compute direction from the max-length raw cone
	let raw_rim = raw_rim_ecef[global_id.x].xyz;
	let summit = read_city_summit(city_index);
	let direction = normalize(raw_rim - summit);

	// (b) Restriction effective — sentinelles écartées par min()
	let t_pays_ray = t_pays[global_id.x];
	let t_cones_ray = t_cones[global_id.x];

	var t_effectif = cone_length_meters;
	if (restriction_mode == 1u) {
		t_effectif = min(t_effectif, t_cones_ray);
	} else if (restriction_mode == 2u) {
		t_effectif = min(t_effectif, t_pays_ray);
	} else if (restriction_mode == 3u) {
		t_effectif = min(t_effectif, min(t_pays_ray, t_cones_ray));
	}

	// (c) Final rim
	let final_rim = summit + direction * t_effectif;

	// (d) Projection via project_display_from_ecef
	let globe_radius = uniforms.projection.w;
	let proj_init = i32(uniforms.projection.x);
	let proj_end = i32(uniforms.projection.y);
	let percent = uniforms.projection.z;

	let ref_start = vec3<f32>(
		uniforms.projection_settings_start_a.x,
		uniforms.projection_settings_start_a.y,
		uniforms.projection_settings_start_a.z,
	);
	let sp1_start = uniforms.projection_settings_start_a.w;
	let sp2_start = uniforms.projection_settings_start_b.x;
	let zz_start = uniforms.projection_settings_start_b.y;

	let ref_end = vec3<f32>(
		uniforms.projection_settings_end_a.x,
		uniforms.projection_settings_end_a.y,
		uniforms.projection_settings_end_a.z,
	);
	let sp1_end = uniforms.projection_settings_end_a.w;
	let sp2_end = uniforms.projection_settings_end_b.x;
	let zz_end = uniforms.projection_settings_end_b.y;

	let projected = project_display_from_ecef(
		final_rim,
		globe_radius,
		earth_radius,
		ref_start, sp1_start, sp2_start, zz_start,
		ref_end, sp1_end, sp2_end, zz_end,
		proj_init, proj_end, percent,
	);

	let scaled = projected * user_scale;
	output_geometry[global_id.x] = vec4<f32>(scaled, 1.0);

	// (e) UVs computed from final rim ECEF (before projection)
	let uv = ecef_to_uv(final_rim.x, final_rim.y, final_rim.z);
	let uv_base = city_index * (azimuth_sample_count + 1u) * 2u + (sample_index + 1u) * 2u;
	output_uvs[uv_base] = uv.x;
	output_uvs[uv_base + 1u] = uv.y;

	if (sample_index == 0u) {
		let apex_uv = ecef_to_uv(summit.x, summit.y, summit.z);
		let apex_uv_base = city_index * (azimuth_sample_count + 1u) * 2u;
		output_uvs[apex_uv_base] = apex_uv.x;
		output_uvs[apex_uv_base + 1u] = apex_uv.y;
	}
}
