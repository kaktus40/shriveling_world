// Projection-only curve vertex shader for curve-projection (REQ-GEN-021).
struct CurveProjParams {
  pointCount : u32,
  startKind : u32, // 0 = globe, 1 = equirectangular
  endKind : u32,
  _pad : u32,
  percent : f32,
  earthRadiusMeters : f32,
  _pad1 : f32,
  _pad2 : f32,
}

@group(0) @binding(0) var<storage, read> curve_centerline_ecef : array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> params : CurveProjParams;
@group(0) @binding(2) var<storage, read_write> curve_vertices : array<f32>;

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
  let idx = gid.x;
  if (idx >= params.pointCount) {
    return;
  }
  let p = curve_centerline_ecef[idx].xyz;
  let t = clamp(params.percent / 100.0, 0.0, 1.0);
  let sp = project_pt(p, params.startKind, params.earthRadiusMeters);
  let ep = project_pt(p, params.endKind, params.earthRadiusMeters);
  let outP = mix(sp, ep, t);
  curve_vertices[idx * 3u + 0u] = outP.x;
  curve_vertices[idx * 3u + 1u] = outP.y;
  curve_vertices[idx * 3u + 2u] = outP.z;
}
