// Exhaustive Moller-Trumbore cone-to-cone intersection kernel (REQ-GEN-015).
@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read> raw_cone_rim_ecef : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> knn_selected_by_sector : array<i32>;
@group(0) @binding(3) var<storage, read_write> t_cones_meters : array<f32>;

const INF_F32 : f32 = 1.0e+38;
const EPS : f32 = 1e-6;
const BARY_EPS : f32 = 1e-5;

fn moller_trumbore(
  o : vec3<f32>,
  d : vec3<f32>,
  v0 : vec3<f32>,
  v1 : vec3<f32>,
  v2 : vec3<f32>,
) -> f32 {
  let e1 = v1 - v0;
  let e2 = v2 - v0;
  let p = cross(d, e2);
  let det = dot(e1, p);
  if (abs(det) <= EPS) {
    return INF_F32;
  }
  let invDet = 1.0 / det;
  let tVec = o - v0;
  let u = dot(tVec, p) * invDet;
  if (u < -BARY_EPS || u > 1.0 + BARY_EPS) {
    return INF_F32;
  }
  let q = cross(tVec, e1);
  let v = dot(d, q) * invDet;
  if (v < -BARY_EPS || u + v > 1.0 + BARY_EPS) {
    return INF_F32;
  }
  let t = dot(e2, q) * invDet;
  if (t > 1e-3) {
    return t;
  }
  return INF_F32;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let rayIdx = gid.x;
  let totalRays = arrayLength(&t_cones_meters);
  if (rayIdx >= totalRays) {
    return;
  }
  let cityCount = arrayLength(&city_matrices);
  let n = totalRays / max(1u, cityCount);
  let c = rayIdx / n;
  let neighborLimit = arrayLength(&knn_selected_by_sector) / max(1u, cityCount);

  let o = city_matrices[c][3].xyz;
  let rim = raw_cone_rim_ecef[rayIdx].xyz;
  let d = normalize(rim - o);
  var bestT : f32 = INF_F32;

  for (var k : u32 = 0u; k < neighborLimit; k = k + 1u) {
    let nb = knn_selected_by_sector[c * neighborLimit + k];
    if (nb < 0 || u32(nb) >= cityCount || u32(nb) == c) {
      continue;
    }
    let nbU = u32(nb);
    let v0 = city_matrices[nbU][3].xyz;
    for (var f : u32 = 0u; f < n; f = f + 1u) {
      let v1 = raw_cone_rim_ecef[nbU * n + f].xyz;
      let v2 = raw_cone_rim_ecef[nbU * n + ((f + 1u) % n)].xyz;
      let t = moller_trumbore(o, d, v0, v1, v2);
      if (t < bestT) {
        bestT = t;
      }
    }
  }

  t_cones_meters[rayIdx] = bestT;
}
