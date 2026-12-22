// 5-point Gauss-Legendre + 50-iter secant curve height solver (REQ-GEN-019).
struct CurveHeightParams {
  curveEdgeCount : u32,
  yearCount : u32,
  modeCount : u32,
  firstYear : i32,
  earthRadiusMeters : f32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
}

struct CurveEdgeMeta {
  yearBegin : i32,
  yearEnd : i32,
  modeDenseIndex : u32,
  thetaRadians : f32,
}

@group(0) @binding(0) var<storage, read> curve_base_controls : array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> curve_edge_meta : array<CurveEdgeMeta>;
@group(0) @binding(2) var<storage, read> annual_globals : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> mode_speed_mps : array<f32>;
@group(0) @binding(4) var<storage, read> params : CurveHeightParams;
@group(0) @binding(5) var<storage, read_write> curve_height_by_edge_year : array<f32>;

const GL5_NODES = array<f32, 5>(
  0.046910077030668,
  0.2307653449471585,
  0.5,
  0.7692346550528415,
  0.953089922969332
);

const GL5_WEIGHTS = array<f32, 5>(
  0.1184634425280945,
  0.2393143352496832,
  0.2844444444444444,
  0.2393143352496832,
  0.1184634425280945
);

fn bezier_arc_length_gl5(
  a : vec3<f32>,
  p : vec3<f32>,
  q : vec3<f32>,
  b : vec3<f32>,
) -> f32 {
  var sum : f32 = 0.0;
  for (var i : u32 = 0u; i < 5u; i = i + 1u) {
    let t = GL5_NODES[i];
    let omt = 1.0 - t;
    let c0 = 3.0 * omt * omt;
    let c1 = 6.0 * omt * t;
    let c2 = 3.0 * t * t;
    let deriv = c0 * (p - a) + c1 * (q - p) + c2 * (b - q);
    sum = sum + GL5_WEIGHTS[i] * length(deriv);
  }
  return sum;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let idx = gid.x;
  let total = params.curveEdgeCount * params.yearCount;
  if (idx >= total) {
    return;
  }

  let e = idx / params.yearCount;
  let yi = idx % params.yearCount;
  let year = params.firstYear + i32(yi);
  let eMeta = curve_edge_meta[e];

  if (year < eMeta.yearBegin || year > eMeta.yearEnd) {
    curve_height_by_edge_year[idx] = -1.0;
    return;
  }

  let vMode = mode_speed_mps[yi * params.modeCount + eMeta.modeDenseIndex];
  if (vMode < 0.0) {
    curve_height_by_edge_year[idx] = -1.0;
    return;
  }

  let R = params.earthRadiusMeters;
  let theta = eMeta.thetaRadians;
  let dMeters = theta * R;
  let dKm = dMeters * 0.001;
  let vMax = annual_globals[yi].x;
  let vModel = select(vMode * max(1e-3, dKm / 2000.0), vMode, dKm >= 2000.0);
  let speedRatio = (vMax * theta) / max(1e-6, 2.0 * vModel);

  if (speedRatio <= 1.0) {
    curve_height_by_edge_year[idx] = 0.0;
    return;
  }

  let a = curve_base_controls[e * 4u + 0u].xyz * R;
  let b = curve_base_controls[e * 4u + 1u].xyz * R;
  let p0 = curve_base_controls[e * 4u + 2u].xyz;
  let q0 = curve_base_controls[e * 4u + 3u].xyz;
  let lTarget = dMeters * speedRatio;

  var h0 : f32 = 0.0;
  var f0 : f32 = bezier_arc_length_gl5(a, p0 * R, q0 * R, b) - lTarget;
  if (abs(f0) <= 10.0) {
    curve_height_by_edge_year[idx] = h0;
    return;
  }

  var h1 : f32 = dMeters * max(1.0, speedRatio - 1.0) * 0.5;
  var rh1 : f32 = R + h1;
  var f1 : f32 = bezier_arc_length_gl5(a, p0 * rh1, q0 * rh1, b) - lTarget;

  for (var iter : u32 = 0u; iter < 50u; iter = iter + 1u) {
    if (abs(f1) <= 10.0 || abs(f1 - f0) <= 1e-5) {
      break;
    }
    let h2 = max(0.0, h1 - (f1 * (h1 - h0)) / (f1 - f0));
    h0 = h1;
    f0 = f1;
    h1 = h2;
    let rh2 = R + h1;
    f1 = bezier_arc_length_gl5(a, p0 * rh2, q0 * rh2, b) - lTarget;
  }

  curve_height_by_edge_year[idx] = h1;
}
