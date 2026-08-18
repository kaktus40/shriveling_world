struct PairwiseTableUniforms {
	values: vec4<u32>, // cityCount, azimuthCellCount, dispatchStride, unused
}

@group(0) @binding(0) var<storage, read> city_lon_lat: array<vec2<f32>>;
@group(0) @binding(1) var<storage, read> uniforms: PairwiseTableUniforms;
@group(0) @binding(2) var<storage, read_write> pair_table: array<vec2<u32>>;

const TWO_PI: f32 = 6.283185307179586;
const RAD_TO_DEG: f32 = 57.29577951308232;

fn azimuth_bits(origin: vec2<f32>, destination: vec2<f32>, cell_count: u32) -> u32 {
	let delta_longitude = destination.x - origin.x;
	let y = sin(delta_longitude) * cos(destination.y);
	let x = cos(origin.y) * sin(destination.y) - sin(origin.y) * cos(destination.y) * cos(delta_longitude);
	let raw = atan2(y, x);
	let positive = select(raw + TWO_PI, raw, raw >= 0.0);
	let bits = positive * RAD_TO_DEG * 100.0;
	return u32(clamp(round(bits), 0.0, f32(cell_count - 1u)));
}

fn pair_distance(origin: vec2<f32>, destination: vec2<f32>) -> f32 {
	let delta_longitude = destination.x - origin.x;
	let central_angle = sin(origin.y) * sin(destination.y) + cos(origin.y) * cos(destination.y) * cos(delta_longitude);
	return acos(clamp(central_angle, -1.0, 1.0));
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let city_count = uniforms.values.x;
	let cell_count = uniforms.values.y;
	let dispatch_stride = uniforms.values.z;
	let pair_count = city_count * city_count;
	let index = dispatch_stride * global_id.y + global_id.x;

	if (index >= pair_count) {
		return;
	}

	let origin_index = index / city_count;
	let destination_index = index % city_count;
	if (origin_index == destination_index) {
		return;
	}

	let origin = city_lon_lat[origin_index];
	let destination = city_lon_lat[destination_index];
	pair_table[index] = vec2<u32>(azimuth_bits(origin, destination, cell_count), bitcast<u32>(pair_distance(origin, destination)));
}