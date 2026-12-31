// O7 Disk-2D [tEnter, tExit] Moller-Trumbore intersection kernel (REQ-GEN-016).
@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read> raw_cone_rim_ecef : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> knn_selected_by_sector : array<i32>;
@group(0) @binding(3) var<storage, read_write> t_cones_meters : array<f32>;

const INF_F32 : f32 = 1.0e+38;
const TWO_PI : f32 = 6.28318530717958647692;
const EPS : f32 = 1e-6;
const BARY_EPS : f32 = 1e-5;

fn normalize_az_2pi(az : f32) -> f32 {
  var m = az % TWO_PI;
  if (m < 0.0) { m = m + TWO_PI; }
  if (m >= TWO_PI) { m = 0.0; }
  return m;
}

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
  if (abs(det) <= EPS) { return INF_F32; }
  let invDet = 1.0 / det;
  let tVec = o - v0;
  let u = dot(tVec, p) * invDet;
  if (u < -BARY_EPS || u > 1.0 + BARY_EPS) { return INF_F32; }
  let q = cross(tVec, e1);
  let v = dot(d, q) * invDet;
  if (v < -BARY_EPS || u + v > 1.0 + BARY_EPS) { return INF_F32; }
  let t = dot(e2, q) * invDet;
  if (t > 1e-3) { return t; }
  return INF_F32;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let rayIdx = gid.x;
  let totalRays = arrayLength(&t_cones_meters);
  if (rayIdx >= totalRays) { return; }
  let cityCount = arrayLength(&city_matrices);
  let n = totalRays / max(1u, cityCount);
  let c = rayIdx / n;
  let neighborLimit = arrayLength(&knn_selected_by_sector) / max(1u, cityCount);

  let o = city_matrices[c][3].xyz;
  let rimSelf = raw_cone_rim_ecef[rayIdx];
  let d = normalize(rimSelf.xyz - o);
  let selfAlpha = rimSelf.w;
  var bestT : f32 = INF_F32;

  for (var k : u32 = 0u; k < neighborLimit; k = k + 1u) {
    let nb = knn_selected_by_sector[c * neighborLimit + k];
    if (nb < 0 || u32(nb) >= cityCount || u32(nb) == c) { continue; }
    let nbU = u32(nb);
    let nbMat = city_matrices[nbU];
    let nbN = nbMat[0].xyz;
    let nbE = nbMat[1].xyz;
    let v0 = nbMat[3].xyz;

    let coneL = length(raw_cone_rim_ecef[nbU * n].xyz - v0);
    let l2 = coneL * coneL * 1.0001;

    let w = o - v0;
    if (selfAlpha <= 1e-4) {
      let dDotW = -dot(d, w);
      if (dDotW > 1e-6) {
        let tVor = 0.5 * dot(w, w) / dDotW;
        if (tVor < bestT) { bestT = tVor; }
      }
      continue;
    }
    let wN = dot(w, nbN);
    let wE = dot(w, nbE);
    let dN = dot(d, nbN);
    let dE = dot(d, nbE);

    let a2 = dN * dN + dE * dE;
    let b2 = 2.0 * (wN * dN + wE * dE);
    let c2 = wN * wN + wE * wE - l2;

    var tEnter : f32 = 0.0;
    var tExit : f32 = coneL;
    if (a2 > 1e-12) {
      let disc = b2 * b2 - 4.0 * a2 * c2;
      if (disc < 0.0) { continue; }
      let sqrtD = sqrt(disc);
      tEnter = max(0.0, (-b2 - sqrtD) / (2.0 * a2));
      tExit = min(coneL, (-b2 + sqrtD) / (2.0 * a2));
      if (tExit < tEnter) { continue; }
    }

    let aN = wN + tEnter * dN;
    let aE = wE + tEnter * dE;
    let bN = wN + tExit * dN;
    let bE = wE + tExit * dE;
    let phiA = normalize_az_2pi(atan2(aE, aN));
    let phiB = normalize_az_2pi(atan2(bE, bN));
    let fA = i32(floor((phiA * f32(n)) / TWO_PI)) % i32(n);
    let fB = i32(floor((phiB * f32(n)) / TWO_PI)) % i32(n);

    let cross2d = aN * bE - aE * bN;
    var startF : i32 = 0;
    var span : i32 = 0;
    if (cross2d >= 0.0) {
      startF = (fA - 1 + i32(n)) % i32(n);
      span = min(i32(n), ((fB - fA + i32(n)) % i32(n)) + 3);
    } else {
      startF = (fB - 1 + i32(n)) % i32(n);
      span = min(i32(n), ((fA - fB + i32(n)) % i32(n)) + 3);
    }

    for (var step : i32 = 0; step < span; step = step + 1) {
      let f = u32((startF + step) % i32(n));
      let rim1 = raw_cone_rim_ecef[nbU * n + f];
      let nbAlpha = rim1.w;
      if (selfAlpha + 1e-4 < nbAlpha || (nbAlpha <= 1e-4 && selfAlpha > 1e-4)) {
        continue;
      }
      let v1 = rim1.xyz;
      let v2 = raw_cone_rim_ecef[nbU * n + ((f + 1u) % n)].xyz;
      let t = moller_trumbore(o, d, v0, v1, v2);
      if (t < bestT) { bestT = t; }
    }
  }

  t_cones_meters[rayIdx] = bestT;
}
