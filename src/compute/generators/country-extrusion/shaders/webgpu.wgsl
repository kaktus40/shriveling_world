// country-extrusion WebGPU compute kernel (REQ-GEN-022, stage 1)
// Applies extrusion height (meters) to top vertices (isExtruded > 0.5).

struct Params {
  vertexCount: u32,
  extrusion: f32,
}

@group(0) @binding(0) var<storage, read> countryInputVertices: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read_write> countryExtrudedLonLat: array<vec4<f32>>;
@group(0) @binding(2) var<uniform> params: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= params.vertexCount) {
    return;
  }
  let v = countryInputVertices[idx];
  let h = v.z + select(0.0, params.extrusion, v.w > 0.5);
  countryExtrudedLonLat[idx] = vec4<f32>(v.x, v.y, h, v.w);
}
