const UNUSED_INDEX: u32 = 0xffffffffu;
const TWO_PI: f32 = 6.283185307179586;
const PI: f32 = 3.141592653589793;
const RAY_TRIANGLE_DETERMINANT_EPSILON: f32 = 1e-7;
const RAY_ORIGIN_EPSILON_METERS: f32 = 1e-5;

struct ConeIntersectionUniforms {
	values: vec4<f32>,
	stability_limit: f32,
	algorithm_mode: f32,
}

struct NeighborWalkResult {
	best_distance: f32,
	best_face: u32,
	tested_count: u32,
}


@group(0) @binding(0) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> raw_rim_ecef: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> overlap_candidates: array<u32>;
@group(0) @binding(3) var<storage, read> overlap_candidate_counts: array<u32>;
@group(0) @binding(4) var<storage, read> uniforms: ConeIntersectionUniforms;
@group(0) @binding(5) var<storage, read_write> t_cones: array<f32>;
@group(0) @binding(7) var<storage, read_write> debug_winning_neighbor: array<u32>;
@group(0) @binding(8) var<storage, read_write> debug_winning_face: array<u32>;
@group(0) @binding(9) var<storage, read_write> debug_tested_count: array<u32>;

fn read_city_summit(city_index: u32) -> vec3<f32> {
	let base = city_index * 4u;
	return city_matrices[base + 3u].xyz;
}

fn normalize_safe(value: vec3<f32>) -> vec3<f32> {
	let len = max(length(value), 0.000001);
	return value / len;
}

fn read_city_lat_lon(city_index: u32) -> vec2<f32> {
	let position = normalize_safe(read_city_summit(city_index));
	return vec2<f32>(asin(clamp(position.y, -1.0, 1.0)), atan2(position.z, position.x));
}

fn read_city_rim(city_index: u32, sample_index: u32, azimuth_sample_count: u32) -> vec3<f32> {
	let rim_index = city_index * azimuth_sample_count + sample_index;
	return raw_rim_ecef[rim_index].xyz;
}

fn intersect_ray_triangle_double_sided(
	ray_origin: vec3<f32>,
	ray_direction: vec3<f32>,
	vertex0: vec3<f32>,
	vertex1: vec3<f32>,
	vertex2: vec3<f32>,
	maximum_distance_meters: f32,
) -> f32 {
	let edge1 = vertex1 - vertex0;
	let edge2 = vertex2 - vertex0;
	let p = cross(ray_direction, edge2);
	let determinant = dot(edge1, p);
	if (abs(determinant) <= RAY_TRIANGLE_DETERMINANT_EPSILON) {
		return -1.0;
	}

	let inverse_determinant = 1.0 / determinant;
	let translated = ray_origin - vertex0;
	let u = dot(translated, p) * inverse_determinant;
	if (u < 0.0 || u > 1.0) {
		return -1.0;
	}

	let q = cross(translated, edge1);
	let v = dot(ray_direction, q) * inverse_determinant;
	if (v < 0.0 || u + v > 1.0) {
		return -1.0;
	}

	let distance_meters = dot(edge2, q) * inverse_determinant;
	if (distance_meters > RAY_ORIGIN_EPSILON_METERS && distance_meters <= maximum_distance_meters) {
		return distance_meters;
	}
	return -1.0;
}

fn safe_mod_i32(value: i32, modulus: i32) -> i32 {
	let r = value % modulus;
	return select(r, r + modulus, r < 0);
}

fn normalize_angle_delta(a: f32) -> f32 {
	var r = a;
	if (r > PI) { r = r - TWO_PI; }
	if (r < -PI) { r = r + TWO_PI; }
	return r;
}

fn positive_angle(a: f32) -> f32 {
	var r = a % TWO_PI;
	if (r < 0.0) { r = r + TWO_PI; }
	return r;
}

fn read_pair_invariants(origin_city_index: u32, destination_city_index: u32) -> vec2<f32> {
	let origin = read_city_lat_lon(origin_city_index);
	let destination = read_city_lat_lon(destination_city_index);
	let delta_longitude = destination.y - origin.y;
	let sin_origin_latitude = sin(origin.x);
	let sin_destination_latitude = sin(destination.x);
	let cos_origin_latitude = cos(origin.x);
	let cos_destination_latitude = cos(destination.x);
	let forward_azimuth_y = sin(delta_longitude) * cos(destination.x);
	let forward_azimuth_x = cos(origin.x) * sin(destination.x) - sin(origin.x) * cos(destination.x) * cos(delta_longitude);
	let forward_azimuth_raw = atan2(forward_azimuth_y, forward_azimuth_x);
	let forward_azimuth = select(forward_azimuth_raw + TWO_PI, forward_azimuth_raw, forward_azimuth_raw >= 0.0);
	let reverse_delta_longitude = -delta_longitude;
	let reverse_azimuth_y = sin(reverse_delta_longitude) * cos(origin.x);
	let reverse_azimuth_x = cos(destination.x) * sin(origin.x) - sin(destination.x) * cos(origin.x) * cos(reverse_delta_longitude);
	let reverse_azimuth_raw = atan2(reverse_azimuth_y, reverse_azimuth_x);
	let reverse_azimuth = select(reverse_azimuth_raw + TWO_PI, reverse_azimuth_raw, reverse_azimuth_raw >= 0.0);
	return vec2<f32>(forward_azimuth, reverse_azimuth);
}

// ── Bidirectional walk algorithm (mode 0) ──────────────────────────

fn walk_neighbor_faces(
	ray_origin: vec3<f32>,
	ray_direction: vec3<f32>,
	neighbor_summit: vec3<f32>,
	neighbor_index: u32,
	azimuth_sample_count: u32,
	start_face: i32,
	direction: i32,
	best_distance: f32,
	best_face: u32,
	tested_count: u32,
	stability_limit: f32,
) -> NeighborWalkResult {
	var stable_steps = 0u;
	var fi = start_face;
	var out_best_distance = best_distance;
	var out_best_face = best_face;
	var out_tested_count = tested_count;

	var rim_cur = read_city_rim(neighbor_index, u32(fi), azimuth_sample_count);
	var rim_nxt = read_city_rim(neighbor_index, (u32(fi) + 1u) % azimuth_sample_count, azimuth_sample_count);

	for (var step = 0u; step < azimuth_sample_count; step = step + 1u) {
		let d = intersect_ray_triangle_double_sided(
			ray_origin, ray_direction,
			neighbor_summit, rim_cur, rim_nxt,
			out_best_distance,
		);
		out_tested_count = out_tested_count + 1u;

		if (d > 0.0) {
			if (d < out_best_distance) {
				out_best_distance = d;
				out_best_face = u32(fi);
				stable_steps = 0u;
			} else {
				stable_steps = stable_steps + 1u;
			}
			if (f32(stable_steps) > stability_limit) { break; }
		}

		fi = safe_mod_i32(fi + direction, i32(azimuth_sample_count));
		if (fi == start_face) { break; }

		if (direction > 0) {
			rim_cur = rim_nxt;
			rim_nxt = read_city_rim(neighbor_index, (u32(fi) + 1u) % azimuth_sample_count, azimuth_sample_count);
		} else {
			rim_nxt = rim_cur;
			rim_cur = read_city_rim(neighbor_index, u32(fi), azimuth_sample_count);
		}
	}

	return NeighborWalkResult(out_best_distance, out_best_face, out_tested_count);
}

fn run_bidirectional(
	ray_origin: vec3<f32>,
	ray_direction: vec3<f32>,
	raw_distance: f32,
	city_index: u32,
	sample_index: u32,
	city_count: u32,
	azimuth_sample_count: u32,
	neighbor_limit: u32,
	stability_limit: f32,
) -> NeighborWalkResult {
	var best_distance = raw_distance;
	var best_face = UNUSED_INDEX;
	var tested_count = 0u;

	let phiA = f32(sample_index) * TWO_PI / f32(azimuth_sample_count);
	let neighbor_start = city_index * neighbor_limit;
	let neighbor_count = overlap_candidate_counts[city_index];

	for (var ni = 0u; ni < neighbor_count; ni = ni + 1u) {
		let neighbor_index = overlap_candidates[neighbor_start + ni];
		if (neighbor_index == UNUSED_INDEX || neighbor_index >= city_count) { continue; }

		let neighbor_summit = read_city_summit(neighbor_index);
		let inv = read_pair_invariants(city_index, neighbor_index);
		let gammaAB = inv.x;
		let gammaBA = inv.y;

		var delta = normalize_angle_delta(phiA - gammaAB);
		let phiB0 = positive_angle(gammaBA - delta);

		let start_face_i = i32(floor(phiB0 * f32(azimuth_sample_count) / TWO_PI));
		let start_face = safe_mod_i32(start_face_i, i32(azimuth_sample_count));

		var delta_to_gamma_ba = normalize_angle_delta(gammaBA - phiB0);
		let forward_dir = select(-1, 1, delta_to_gamma_ba >= 0.0);

		let fwd_result = walk_neighbor_faces(
			ray_origin, ray_direction, neighbor_summit,
			neighbor_index, azimuth_sample_count,
			start_face, forward_dir,
			best_distance, best_face, tested_count,
			stability_limit,
		);
		best_distance = fwd_result.best_distance;
		best_face = fwd_result.best_face;
		tested_count = fwd_result.tested_count;

		let backward_start = safe_mod_i32(start_face - forward_dir, i32(azimuth_sample_count));
		let bwd_result = walk_neighbor_faces(
			ray_origin, ray_direction, neighbor_summit,
			neighbor_index, azimuth_sample_count,
			backward_start, -forward_dir,
			best_distance, best_face, tested_count,
			stability_limit,
		);
		best_distance = bwd_result.best_distance;
		best_face = bwd_result.best_face;
		tested_count = bwd_result.tested_count;
	}

	return NeighborWalkResult(best_distance, best_face, tested_count);
}

// ── Exhaustive naive algorithm (mode 1) ────────────────────────────

fn run_exhaustive(
	ray_origin: vec3<f32>,
	ray_direction: vec3<f32>,
	raw_distance: f32,
	city_index: u32,
	city_count: u32,
	azimuth_sample_count: u32,
	neighbor_limit: u32,
) -> NeighborWalkResult {
	var best_distance = raw_distance;
	var best_face = UNUSED_INDEX;
	var tested_count = 0u;

	let neighbor_start = city_index * neighbor_limit;
	let neighbor_count = overlap_candidate_counts[city_index];

	for (var ni = 0u; ni < neighbor_count; ni = ni + 1u) {
		let neighbor_index = overlap_candidates[neighbor_start + ni];
		if (neighbor_index == UNUSED_INDEX || neighbor_index >= city_count) { continue; }

		let neighbor_summit = read_city_summit(neighbor_index);

		for (var fi = 0u; fi < azimuth_sample_count; fi = fi + 1u) {
			let next_fi = (fi + 1u) % azimuth_sample_count;
			let rim0 = read_city_rim(neighbor_index, fi, azimuth_sample_count);
			let rim1 = read_city_rim(neighbor_index, next_fi, azimuth_sample_count);

			let d = intersect_ray_triangle_double_sided(
				ray_origin, ray_direction,
				neighbor_summit, rim0, rim1,
				best_distance,
			);
			tested_count = tested_count + 1u;

			if (d > 0.0 && d < best_distance) {
				best_distance = d;
				best_face = fi;
			}
		}
	}

	return NeighborWalkResult(best_distance, best_face, tested_count);
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let total_rays = u32(uniforms.values.x);
	if (global_id.x >= total_rays) { return; }

	let city_count = u32(uniforms.values.y);
	let azimuth_sample_count = u32(uniforms.values.z);
	let neighbor_limit = u32(uniforms.values.w);

	let city_index = global_id.x / azimuth_sample_count;
	let sample_index = global_id.x % azimuth_sample_count;

	if (city_index >= city_count || sample_index >= azimuth_sample_count) { return; }

	let ray_origin = read_city_summit(city_index);
	let raw_rim_point = read_city_rim(city_index, sample_index, azimuth_sample_count);
	let ray_direction = normalize(raw_rim_point - ray_origin);
	let raw_distance = length(raw_rim_point - ray_origin);

	var winning_neighbor = UNUSED_INDEX;
	var result: NeighborWalkResult;

	if (uniforms.algorithm_mode > 0.5) {
		result = run_exhaustive(
			ray_origin, ray_direction, raw_distance,
			city_index, city_count, azimuth_sample_count, neighbor_limit,
		);
	} else {
		result = run_bidirectional(
			ray_origin, ray_direction, raw_distance,
			city_index, sample_index, city_count,
			azimuth_sample_count, neighbor_limit,
			uniforms.stability_limit,
		);
	}

	if (result.best_distance < raw_distance) {
		let neighbor_start = city_index * neighbor_limit;
		let neighbor_count = overlap_candidate_counts[city_index];
		for (var ni = 0u; ni < neighbor_count; ni = ni + 1u) {
			if (overlap_candidates[neighbor_start + ni] != UNUSED_INDEX) {
				winning_neighbor = overlap_candidates[neighbor_start + ni];
				break;
			}
		}
	}

	t_cones[global_id.x] = result.best_distance;
	debug_winning_neighbor[global_id.x] = winning_neighbor;
	debug_winning_face[global_id.x] = result.best_face;
	debug_tested_count[global_id.x] = result.tested_count;
}
