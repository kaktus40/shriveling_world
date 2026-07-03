const RAY_TRIANGLE_DETERMINANT_EPSILON: f32 = 1e-7;
const RAY_ORIGIN_EPSILON_METERS: f32 = 1e-5;
const UNUSED_INDEX: u32 = 0xffffffffu;

struct ConeIntersectionUniforms {
	values: vec4<f32>,
}

@group(0) @binding(0) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> raw_rim_ecef: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> overlap_candidates: array<u32>;
@group(0) @binding(3) var<storage, read> overlap_candidate_counts: array<u32>;
@group(0) @binding(4) var<storage, read> uniforms: ConeIntersectionUniforms;
@group(0) @binding(5) var<storage, read_write> ciseled_rim_ecef: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> intersection_distances: array<f32>;
@group(0) @binding(7) var<storage, read_write> winning_neighbor_indexes: array<u32>;
@group(0) @binding(8) var<storage, read_write> winning_face_indexes: array<u32>;
@group(0) @binding(9) var<storage, read_write> tested_face_counts: array<u32>;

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

fn is_preferred_intersection(
	distance_meters: f32,
	neighbor_city_index: u32,
	face_index: u32,
	best_distance_meters: f32,
	winning_neighbor_city_index: u32,
	winning_face_index: u32,
) -> bool {
	return distance_meters < best_distance_meters ||
		(
			distance_meters == best_distance_meters &&
			winning_neighbor_city_index != UNUSED_INDEX &&
			(
				neighbor_city_index < winning_neighbor_city_index ||
				(neighbor_city_index == winning_neighbor_city_index && face_index < winning_face_index)
			)
		);
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let total_rays = u32(uniforms.values.x);
	if (global_id.x >= total_rays) {
		return;
	}

	let city_count = u32(uniforms.values.y);
	let azimuth_sample_count = u32(uniforms.values.z);
	let neighbor_limit = u32(uniforms.values.w);

	let city_index = global_id.x / azimuth_sample_count;
	let sample_index = global_id.x % azimuth_sample_count;

	if (city_index >= city_count || sample_index >= azimuth_sample_count) {
		return;
	}

	let ray_origin = read_city_summit(city_index);
	let raw_rim_point = read_city_rim(city_index, sample_index, azimuth_sample_count);
	let ray_direction = normalize(raw_rim_point - ray_origin);
	let raw_distance = length(raw_rim_point - ray_origin);

	var best_distance = raw_distance;
	var winning_neighbor = UNUSED_INDEX;
	var winning_face = UNUSED_INDEX;
	var tested_count = 0u;

	let neighbor_start = city_index * neighbor_limit;

	for (var ni = 0u; ni < overlap_candidate_counts[city_index]; ni = ni + 1u) {
		let neighbor_index = overlap_candidates[neighbor_start + ni];
		if (neighbor_index == UNUSED_INDEX || neighbor_index >= city_count) {
			continue;
		}

		let neighbor_summit = read_city_summit(neighbor_index);

		for (var fi = 0u; fi < azimuth_sample_count; fi = fi + 1u) {
			let face_rim0 = read_city_rim(neighbor_index, fi, azimuth_sample_count);
			let next_fi = (fi + 1u) % azimuth_sample_count;
			let face_rim1 = read_city_rim(neighbor_index, next_fi, azimuth_sample_count);

			let distance = intersect_ray_triangle_double_sided(
				ray_origin,
				ray_direction,
				neighbor_summit,
				face_rim0,
				face_rim1,
				best_distance,
			);
			tested_count = tested_count + 1u;

			if (distance > 0.0 && distance < best_distance) {
				best_distance = distance;
				winning_neighbor = neighbor_index;
				winning_face = fi;
			}
		}
	}

	let ciseled_rim = ray_origin + ray_direction * best_distance;
	ciseled_rim_ecef[global_id.x] = vec4<f32>(ciseled_rim, 1.0);
	intersection_distances[global_id.x] = best_distance;
	winning_neighbor_indexes[global_id.x] = winning_neighbor;
	winning_face_indexes[global_id.x] = winning_face;
	tested_face_counts[global_id.x] = tested_count;
}
