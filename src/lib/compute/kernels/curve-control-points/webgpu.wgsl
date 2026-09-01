struct CurveControlPointsUniforms {
	values: vec4<u32>, // edgeCount, earthRadiusMetersBits, dispatchStride, unused
}

@group(0) @binding(0) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> edge_pairs: array<vec2<u32>>;
@group(0) @binding(2) var<storage, read> uniforms: CurveControlPointsUniforms;
@group(0) @binding(3) var<storage, read_write> curve_controls: array<vec4<f32>>;

// Column-major 4x4 NED->ECEF matrix, 4 consecutive vec4 per city; the fourth
// column holds the city position in ECEF meters.
fn read_city_position(city_index: u32) -> vec3<f32> {
	return city_matrices[city_index * 4u + 3u].xyz;
}

// Re-projects a chord point back onto the sphere of the given radius.
fn project_to_sphere(x: f32, y: f32, z: f32, radius: f32) -> vec3<f32> {
	let length_squared = x * x + y * y + z * z;
	if (length_squared <= 1e-24) {
		return vec3<f32>(0.0);
	}
	let scale = radius / sqrt(length_squared);
	return vec3<f32>(x * scale, y * scale, z * scale);
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	let edge_count = uniforms.values.x;
	let radius = bitcast<f32>(uniforms.values.y);
	let dispatch_stride = uniforms.values.z;
	let edge_index = dispatch_stride * global_id.y + global_id.x;
	if (edge_index >= edge_count) {
		return;
	}

	let pair = edge_pairs[edge_index];
	let a = read_city_position(pair.x);
	let b = read_city_position(pair.y);
	let delta = b - a;
	let ptemp = a + delta * 0.25;
	let qtemp = a + delta * 0.75;
	let p = project_to_sphere(ptemp.x, ptemp.y, ptemp.z, radius);
	let q = project_to_sphere(qtemp.x, qtemp.y, qtemp.z, radius);

	let base = edge_index * 4u;
	curve_controls[base] = vec4<f32>(a, 1.0);
	curve_controls[base + 1u] = vec4<f32>(p, 1.0);
	curve_controls[base + 2u] = vec4<f32>(q, 1.0);
	curve_controls[base + 3u] = vec4<f32>(b, 1.0);
}