struct CityDataBuffer {
	values: array<vec4<f32>>,
}

struct ContourMetaBuffer {
	values: array<vec4<f32>>,
}

struct ContourNVectorBuffer {
	values: array<vec4<f32>>,
}

struct RayCastUniforms {
	values: vec4<f32>,
}

struct OutputBuffer {
	values: array<f32>,
}

@group(0) @binding(0) var<storage, read> city_data: CityDataBuffer;
@group(0) @binding(1) var<storage, read> contour_meta: ContourMetaBuffer;
@group(0) @binding(2) var<storage, read> contour_nvectors: ContourNVectorBuffer;
@group(0) @binding(3) var<storage, read> uniforms: RayCastUniforms;
@group(0) @binding(4) var<storage, read_write> output_t_pays: OutputBuffer;

const TWO_PI: f32 = 6.283185307179586;
const EPSILON: f32 = 1e-10;
const EARTH_RADIUS_METERS: f32 = 6_371_000.0;

fn lon_lat_to_nvector(lon: f32, lat: f32) -> vec3<f32> {
	let cos_lat = cos(lat);
	return vec3<f32>(cos_lat * cos(lon), cos_lat * sin(lon), sin(lat));
}

fn local_east(n: vec3<f32>) -> vec3<f32> {
	let norm = length(vec2<f32>(-n.y, n.x));
	if (norm > EPSILON) {
		return vec3<f32>(-n.y / norm, n.x / norm, 0.0);
	}
	return vec3<f32>(1.0, 0.0, 0.0);
}

fn local_north(n: vec3<f32>, east: vec3<f32>) -> vec3<f32> {
	return vec3<f32>(
		n.y * east.z - n.z * east.y,
		n.z * east.x - n.x * east.z,
		n.x * east.y - n.y * east.x,
	);
}

fn great_circle_normal(n: vec3<f32>, north: vec3<f32>, east: vec3<f32>, bearing: f32) -> vec3<f32> {
	let d = cos(bearing) * north + sin(bearing) * east;
	let gc = vec3<f32>(
		n.y * d.z - n.z * d.y,
		n.z * d.x - n.x * d.z,
		n.x * d.y - n.y * d.x,
	);
	let norm = length(gc);
	if (norm < EPSILON) {
		return vec3<f32>(0.0, 0.0, 1.0);
	}
	return gc / norm;
}

fn ndistance(a: vec3<f32>, b: vec3<f32>) -> f32 {
	return acos(clamp(dot(a, b), -1.0, 1.0));
}

fn bearing_between(north: vec3<f32>, east: vec3<f32>, point: vec3<f32>) -> f32 {
	let s_theta = dot(point, east);
	let c_theta = dot(point, north);
	let angle = atan2(s_theta, c_theta);
	return select(angle + TWO_PI, angle, angle >= 0.0);
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let city_count = arrayLength(&city_data.values);
	let azimuth_sample_count = u32(uniforms.values.x);
	let ray_count = city_count * azimuth_sample_count;
	let ray_index = global_id.x;
	if (ray_index >= ray_count || azimuth_sample_count == 0u) {
		return;
	}

	let city_index = ray_index / azimuth_sample_count;
	let sample_index = ray_index - city_index * azimuth_sample_count;
	let city = city_data.values[city_index];
	let contour_index = i32(round(city.z));
	if (contour_index < 0) {
		output_t_pays.values[ray_index] = 1.0 / 0.0;
		return;
	}

	let contour_count = arrayLength(&contour_meta.values);
	if (u32(contour_index) >= contour_count) {
		output_t_pays.values[ray_index] = 1.0 / 0.0;
		return;
	}

	let meta = contour_meta.values[u32(contour_index)];
	let contour_offset = i32(round(meta.x));
	let contour_size = i32(round(meta.y));
	if (contour_size < 3) {
		output_t_pays.values[ray_index] = 1.0 / 0.0;
		return;
	}

	let city_n = lon_lat_to_nvector(city.x, city.y);
	let east = local_east(city_n);
	let north = local_north(city_n, east);
	let bearing = f32(sample_index) * TWO_PI / f32(azimuth_sample_count);
	let gc_normal = great_circle_normal(city_n, north, east, bearing);
	let half_sample_radians = 3.141592653589793 / f32(azimuth_sample_count);
	var min_distance_radians = 1.0 / 0.0;

	for (var edge_idx: i32 = 0; edge_idx < 8192; edge_idx = edge_idx + 1) {
		if (edge_idx >= contour_size) {
			break;
		}
		let a_index = contour_offset + edge_idx;
		let b_index = contour_offset + ((edge_idx + 1) % contour_size);
		let a = contour_nvectors.values[u32(a_index)].xyz;
		let b = contour_nvectors.values[u32(b_index)].xyz;
		let ab = b - a;
		let denom = dot(ab, gc_normal);
		if (abs(denom) < EPSILON) {
			continue;
		}
		let k = -dot(a, gc_normal) / denom;
		if (k < 0.0 || k > 1.0) {
			continue;
		}
		let intersect = normalize(a + k * ab);
		let azimuth = bearing_between(north, east, intersect);
		var delta = azimuth - bearing;
		if (delta > 3.141592653589793) {
			delta = delta - TWO_PI;
		}
		if (delta < -3.141592653589793) {
			delta = delta + TWO_PI;
		}
		if (abs(delta) > half_sample_radians) {
			continue;
		}
		let dist = ndistance(city_n, intersect);
		if (dist < min_distance_radians) {
			min_distance_radians = dist;
		}
	}

	output_t_pays.values[ray_index] = min_distance_radians * EARTH_RADIUS_METERS;
}
