struct ConeIntersectionUniforms {
	values: vec4<f32>,
	stability_limit: f32,
}

@group(0) @binding(0) var<storage, read> uniforms: ConeIntersectionUniforms;
@group(0) @binding(1) var<storage, read> city_matrices: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> raw_rim_ecef: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> t_cones: array<f32>;

fn read_city_summit(city_index: u32) -> vec3<f32> {
	let base = city_index * 4u;
	return city_matrices[base + 3u].xyz;
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
	if (global_id.x == 0u) {
		t_cones[0u] = length(raw_rim_ecef[0u].xyz - read_city_summit(0u));
	} else {
		t_cones[global_id.x] = 0.0;
	}
}
