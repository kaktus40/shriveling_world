// Option A fused stream compute kernel placeholder for cone-length-knn-base (L17-WEBGPU).
@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read_write> knn_base_pool : array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  _ = gid;
  _ = city_matrices[0];
  _ = knn_base_pool[0];
}
