const TWO_PI: f32 = 6.283185307179586;

struct StaticTownUniforms {
	values: vec4<u32>, // cityCount, earthRadiusBits, sectorCount, dispatchStride
}

@group(0) @binding(0) var<storage, read> city_lon_lat: array<vec2<f32>>;
@group(0) @binding(1) var<storage, read> uniforms: StaticTownUniforms;
@group(0) @binding(2) var<storage, read_write> city_matrices: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> pair_invariants: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> pair_sector_indexes: array<u32>;
@group(0) @binding(5) var<storage, read_write> pair_curve_controls: array<vec4<f32>>;

fn spherical_to_cartesian(lon: f32, lat: f32, radius: f32) -> vec3<f32> {
	let cos_lat = cos(lat);
	return vec3<f32>(
		radius * cos_lat * cos(lon),
		radius * sin(lat),
		radius * cos_lat * sin(lon),
	);
}

fn ned_north(lon: f32, lat: f32) -> vec3<f32> {
	return normalize(vec3<f32>(-sin(lat) * cos(lon), -sin(lat) * sin(lon), cos(lat)));
}

fn ned_east(lon: f32) -> vec3<f32> {
	return normalize(vec3<f32>(-sin(lon), cos(lon), 0.0));
}

fn ned_down(lon: f32, lat: f32) -> vec3<f32> {
	return normalize(vec3<f32>(-cos(lat) * cos(lon), -cos(lat) * sin(lon), -sin(lat)));
}

fn angular_distance(origin: vec2<f32>, destination: vec2<f32>) -> f32 {
	let delta_lon = destination.x - origin.x;
	let central_angle = sin(origin.y) * sin(destination.y) + cos(origin.y) * cos(destination.y) * cos(delta_lon);
	return acos(clamp(central_angle, -1.0, 1.0));
}

fn azimuth(origin: vec2<f32>, destination: vec2<f32>) -> f32 {
	if (origin.x == destination.x && origin.y == destination.y) {
		return 0.0;
	}
	let delta_lon = destination.x - origin.x;
	let y = sin(delta_lon) * cos(destination.y);
	let x = cos(origin.y) * sin(destination.y) - sin(origin.y) * cos(destination.y) * cos(delta_lon);
	let angle = atan2(y, x);
	return select(angle + TWO_PI, angle, angle >= 0.0);
}

fn midpoint_on_sphere(left: vec3<f32>, right: vec3<f32>, fallback: vec3<f32>, radius: f32) -> vec3<f32> {
	let sum = left + right;
	let sum_length = length(sum);
	if (sum_length == 0.0) {
		return fallback;
	}
	return normalize(sum) * radius;
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let city_count = u32(uniforms.values.x);
	let radius = bitcast<f32>(uniforms.values.y);
	let sector_count = u32(uniforms.values.z);
	let dispatch_stride = u32(uniforms.values.w);
	let pair_count = city_count * city_count;
	let index = dispatch_stride * global_id.y + global_id.x;

	if (index < city_count) {
		let lon_lat = city_lon_lat[index];
		let matrix_base = index * 4u;
		city_matrices[matrix_base] = vec4<f32>(ned_north(lon_lat.x, lon_lat.y), 0.0);
		city_matrices[matrix_base + 1u] = vec4<f32>(ned_east(lon_lat.x), 0.0);
		city_matrices[matrix_base + 2u] = vec4<f32>(ned_down(lon_lat.x, lon_lat.y), 0.0);
		city_matrices[matrix_base + 3u] = vec4<f32>(spherical_to_cartesian(lon_lat.x, lon_lat.y, radius), 1.0);
	}

	if (index >= pair_count) {
		return;
	}

	let origin_index = index / city_count;
	let destination_index = index % city_count;
	let origin = city_lon_lat[origin_index];
	let destination = city_lon_lat[destination_index];
	let forward_azimuth = azimuth(origin, destination);
	let reverse_azimuth = azimuth(destination, origin);
	let theta = angular_distance(origin, destination);
	pair_invariants[index] = vec4<f32>(forward_azimuth, reverse_azimuth, theta, 0.0);
	pair_sector_indexes[index] = min(sector_count - 1u, u32(floor((forward_azimuth * f32(sector_count)) / TWO_PI)));

	let point_a = spherical_to_cartesian(origin.x, origin.y, radius);
	let point_b = spherical_to_cartesian(destination.x, destination.y, radius);
	let midpoint = select(midpoint_on_sphere(point_a, point_b, point_a, radius), point_a, origin_index == destination_index);
	let point_p = select(midpoint_on_sphere(point_a, midpoint, point_a, radius), point_a, origin_index == destination_index);
	let point_q = select(midpoint_on_sphere(midpoint, point_b, point_b, radius), point_b, origin_index == destination_index);
	let curve_base = index * 4u;
	pair_curve_controls[curve_base] = vec4<f32>(point_a, 1.0);
	pair_curve_controls[curve_base + 1u] = vec4<f32>(point_p, 1.0);
	pair_curve_controls[curve_base + 2u] = vec4<f32>(point_q, 1.0);
	pair_curve_controls[curve_base + 3u] = vec4<f32>(point_b, 1.0);
}
