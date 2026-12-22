// Sector re-binning compute kernel placeholder for knn-topology-regroup (REQ-GEN-009).
@group(0) @binding(0) var<storage, read> knn_base_pool : array<u32>;
@group(0) @binding(1) var<storage, read_write> knn_selected_by_sector : array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let idx = gid.x;
  if (idx < arrayLength(&knn_selected_by_sector)) {
    knn_selected_by_sector[idx] = knn_base_pool[idx];
  }
}
