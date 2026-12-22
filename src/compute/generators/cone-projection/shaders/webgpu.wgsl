// Cone projection kernel for cone-projection (REQ-GEN-017).
@group(0) @binding(0) var<storage, read> cone_final_ecef : array<vec4<f32>>;
@group(0) @binding(1) var<storage, read_write> cone_vertices : array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let idx = gid.x;
  if (idx < arrayLength(&cone_final_ecef)) {
    let p = cone_final_ecef[idx];
    cone_vertices[idx * 3u + 0u] = p.x;
    cone_vertices[idx * 3u + 1u] = p.y;
    cone_vertices[idx * 3u + 2u] = p.z;
  }
}
