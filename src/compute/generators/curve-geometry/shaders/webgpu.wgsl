// Cubic Bezier centerline evaluation using precomputed Bernstein weights (REQ-GEN-021).
struct CurveGeomParams {
  activeCurveCount : u32,
  pointsPerCurve : u32,
  yearCount : u32,
  yearIndex : u32,
  earthRadiusMeters : f32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
}

@group(0) @binding(0) var<storage, read> curve_base_controls : array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> curve_height_by_edge_year : array<f32>;
@group(0) @binding(2) var<storage, read> bernstein_weights : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> active_edge_indices : array<u32>;
@group(0) @binding(4) var<storage, read> params : CurveGeomParams;
@group(0) @binding(5) var<storage, read_write> curve_centerline_ecef : array<vec4<f32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let idx = gid.x;
  let total = params.activeCurveCount * params.pointsPerCurve;
  if (idx >= total) {
    return;
  }

  let ai = idx / params.pointsPerCurve;
  let s = idx % params.pointsPerCurve;
  let e = active_edge_indices[ai];
  let h = curve_height_by_edge_year[e * params.yearCount + params.yearIndex];
  let R = params.earthRadiusMeters;
  let rh = R + h;

  let a = curve_base_controls[e * 4u + 0u].xyz * R;
  let b = curve_base_controls[e * 4u + 1u].xyz * R;
  let p = curve_base_controls[e * 4u + 2u].xyz * rh;
  let q = curve_base_controls[e * 4u + 3u].xyz * rh;
  let w = bernstein_weights[s];

  let pos = w.x * a + w.y * p + w.z * q + w.w * b;
  curve_centerline_ecef[idx] = vec4<f32>(pos, 1.0);
}
