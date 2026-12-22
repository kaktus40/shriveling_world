// Raw cone rim compute kernel for raw-cones (REQ-GEN-014).
@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read_write> raw_cone_rim_ecef : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> cone_alpha_by_ray : array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let idx = gid.x;
  if (idx < arrayLength(&cone_alpha_by_ray)) {
    _ = city_matrices[0];
    raw_cone_rim_ecef[idx] = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    cone_alpha_by_ray[idx] = 0.0;
  }
}
