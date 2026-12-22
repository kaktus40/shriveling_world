// Projection-only cone vertex kernel for cone-projection (REQ-GEN-017).
struct ConeProjParams {
  cityCount : u32,
  azimuthSampleCount : u32,
  startKind : u32, // 0 = globe, 1 = equirectangular
  endKind : u32,
  percent : f32,
  earthRadiusMeters : f32,
  _pad1 : f32,
  _pad2 : f32,
}

@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read> cone_final_ecef : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> params : ConeProjParams;
@group(0) @binding(3) var<storage, read_write> cone_vertices : array<f32>;

fn project_pt(p : vec3<f32>, kind : u32, R : f32) -> vec3<f32> {
  if (kind == 1u) {
    let r = max(1e-3, length(p));
    let lon = atan2(p.y, p.x);
    let lat = asin(clamp(p.z / r, -1.0, 1.0));
    return vec3<f32>(R * lon, R * lat, r - R);
  }
  return p;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let vertsPerCity = params.azimuthSampleCount + 1u;
  let totalVerts = params.cityCount * vertsPerCity;
  let vIdx = gid.x;
  if (vIdx >= totalVerts) {
    return;
  }

  let c = vIdx / vertsPerCity;
  let localV = vIdx % vertsPerCity;
  var p : vec3<f32>;
  if (localV == 0u) {
    p = city_matrices[c][3].xyz;
  } else {
    p = cone_final_ecef[c * params.azimuthSampleCount + (localV - 1u)].xyz;
  }

  let t = clamp(params.percent / 100.0, 0.0, 1.0);
  let sp = project_pt(p, params.startKind, params.earthRadiusMeters);
  let ep = project_pt(p, params.endKind, params.earthRadiusMeters);
  let outP = mix(sp, ep, t);
  cone_vertices[vIdx * 3u + 0u] = outP.x;
  cone_vertices[vIdx * 3u + 1u] = outP.y;
  cone_vertices[vIdx * 3u + 2u] = outP.z;
}
