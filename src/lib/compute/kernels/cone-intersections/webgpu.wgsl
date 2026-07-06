const RAY_TRIANGLE_DETERMINANT_EPSILON: f32 = 1e-7;
const RAY_ORIGIN_EPSILON_METERS: f32 = 1e-5;
const UNUSED_INDEX: u32 = 0xffffffffu;
const TWO_PI: f32 = 6.283185307179586;
const PI: f32 = 3.141592653589793;

struct ConeIntersectionUniforms {
	values: vec4<f32>,
	stability_limit: f32,
}

@group(0) @binding(0) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> raw_rim_ecef: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> overlap_candidates: array<u32>;
@group(0) @binding(3) var<storage, read> overlap_candidate_counts: array<u32>;
@group(0) @binding(4) var<storage, read> uniforms: ConeIntersectionUniforms;
@group(0) @binding(5) var<storage, read_write> t_cones: array<f32>;
@group(0) @binding(6) var<storage, read> pair_invariants: array<vec2<f32>>;
#ifdef DEBUG_INTERSECTION_METADATA
@group(0) @binding(7) var<storage, read_write> debug_winning_neighbor: array<u32>;
@group(0) @binding(8) var<storage, read_write> debug_winning_face: array<u32>;
@group(0) @binding(9) var<storage, read_write> debug_tested_count: array<u32>;
#endif

fn read_city_summit(city_index: u32) -> vec3<f32> {
	let base = city_index * 4u;
	return city_matrices[base + 3u].xyz;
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

fn face_azimuth(sample_index: u32, azimuth_sample_count: u32) -> f32 {
	return f32(sample_index) * TWO_PI / f32(azimuth_sample_count);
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

fn walk_neighbor_faces(
	ray_origin: vec3<f32>,
	ray_direction: vec3<f32>,
	neighbor_summit: vec3<f32>,
	neighbor_index: u32,
	azimuth_sample_count: u32,
	start_face: i32,
	direction: i32,
	best_distance: ptr<function, f32>,
	best_face: ptr<function, u32>,
	tested_count: ptr<function, u32>,
	stability_limit: u32,
) {
	var stable_steps = 0u;
	var fi = start_face;

	// Pre-read both rims for the first face
	var rim_cur = read_city_rim(neighbor_index, u32(fi), azimuth_sample_count);
	var rim_nxt = read_city_rim(neighbor_index, (u32(fi) + 1u) % azimuth_sample_count, azimuth_sample_count);

	for (var step = 0u; step < azimuth_sample_count; step = step + 1u) {
		let d = intersect_ray_triangle_double_sided(
			ray_origin, ray_direction,
			neighbor_summit, rim_cur, rim_nxt,
			*best_distance,
		);

		*tested_count = *tested_count + 1u;

		if (d > 0.0) {
			if (d < *best_distance) {
				*best_distance = d;
				*best_face = u32(fi);
				stable_steps = 0u;
			} else {
				stable_steps = stable_steps + 1u;
			}
			if (f32(stable_steps) > stability_limit) { break; }
		}

		fi = safe_mod_i32(fi + direction, i32(azimuth_sample_count));
		if (fi == start_face) { break; }

		// Slide the cache window: 1 read per face instead of 2
		if (direction > 0) {
			rim_cur = rim_nxt;
			rim_nxt = read_city_rim(neighbor_index, (u32(fi) + 1u) % azimuth_sample_count, azimuth_sample_count);
		} else {
			rim_nxt = rim_cur;
			rim_cur = read_city_rim(neighbor_index, u32(fi), azimuth_sample_count);
		}
	}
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

	var best_distance = raw_distance;
	var winning_neighbor = UNUSED_INDEX;
	var winning_face = UNUSED_INDEX;
	var tested_count = 0u;

	let phiA = face_azimuth(sample_index, azimuth_sample_count);
	let neighbor_start = city_index * neighbor_limit;

	for (var ni = 0u; ni < overlap_candidate_counts[city_index]; ni = ni + 1u) {
		let neighbor_index = overlap_candidates[neighbor_start + ni];
		if (neighbor_index == UNUSED_INDEX || neighbor_index >= city_count) { continue; }

		let neighbor_summit = read_city_summit(neighbor_index);

		// Pair invariants: gammaAB (azimuth A->B), gammaBA (azimuth B->A)
		let inv = pair_invariants[neighbor_start + ni];
		let gammaAB = inv.x;
		let gammaBA = inv.y;

		// phiB0 = positiveAngle(gammaBA - normalizeAngleDelta(phiA - gammaAB))
		let phiB0 = positive_angle(gammaBA - normalize_angle_delta(phiA - gammaAB));

		let start_face_i = i32(floor(phiB0 * f32(azimuth_sample_count) / TWO_PI));
		let start_face = safe_mod_i32(start_face_i, i32(azimuth_sample_count));

		// Direction toward gammaBA
		let deltaToGammaBA = normalize_angle_delta(gammaBA - phiB0);
		let forward_dir = select(-1, 1, deltaToGammaBA >= 0.0);

		// Forward walk
		let fwd_before = best_distance;
		var fwd_tested = 0u;
		walk_neighbor_faces(
			ray_origin, ray_direction, neighbor_summit,
			neighbor_index, azimuth_sample_count,
			start_face, forward_dir,
			&best_distance, &winning_face, &fwd_tested,
			uniforms.stability_limit
		);
		tested_count = tested_count + fwd_tested;
		if (best_distance < fwd_before) { winning_neighbor = neighbor_index; }

		// Backward walk
		let bwd_before = best_distance;
		let backward_start = safe_mod_i32(start_face - forward_dir, i32(azimuth_sample_count));
		var bwd_tested = 0u;
		walk_neighbor_faces(
			ray_origin, ray_direction, neighbor_summit,
			neighbor_index, azimuth_sample_count,
			backward_start, -forward_dir,
			&best_distance, &winning_face, &bwd_tested,
			uniforms.stability_limit
		);
		tested_count = tested_count + bwd_tested;
		if (best_distance < bwd_before) { winning_neighbor = neighbor_index; }
	}

	t_cones[global_id.x] = best_distance;

	#ifdef DEBUG_INTERSECTION_METADATA
	debug_winning_neighbor[global_id.x] = winning_neighbor;
	debug_winning_face[global_id.x] = winning_face;
	debug_tested_count[global_id.x] = tested_count;
	#endif
}
