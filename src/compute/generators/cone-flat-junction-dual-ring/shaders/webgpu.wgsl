// Piste B WebGPU compute kernel for cone-flat-junction-dual-ring (REQ-GEN-031).
// Writes midRing (d/4 valley or 0.5*(apex+rim)) and outerRim (d/2 ridge or rim).
@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read> cone_alpha_by_ray : array<f32>;
@group(0) @binding(2) var<storage, read> knn_selected_by_sector : array<i32>;
@group(0) @binding(3) var<storage, read> cone_rim_ecef : array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> mid_ring_ecef : array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> outer_ring_ecef : array<vec4<f32>>;

const TWO_PI : f32 = 6.28318530717958647692;
const HALF_PI : f32 = 1.57079632679489661923;
const EARTH_R : f32 = 6371000.0;
const FLAT_EPS : f32 = 1e-4;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let rayIdx = gid.x;
  let totalRays = arrayLength(&cone_alpha_by_ray);
  if (rayIdx >= totalRays) { return; }
  let cityCount = arrayLength(&city_matrices);
  let n = totalRays / max(1u, cityCount);
  let c = rayIdx / n;
  let r = rayIdx % n;
  let neighborLimit = arrayLength(&knn_selected_by_sector) / max(1u, cityCount);

  let mat = city_matrices[c];
  let cPos = mat[3].xyz;
  let rim = cone_rim_ecef[rayIdx].xyz;
  let selfAlpha = cone_alpha_by_ray[c * n];
  if (selfAlpha <= FLAT_EPS) {
    mid_ring_ecef[rayIdx] = vec4<f32>(0.5 * (cPos + rim), 1.0);
    outer_ring_ecef[rayIdx] = vec4<f32>(rim, 1.0);
    return;
  }

  let u = normalize(cPos);
  let cN = mat[0].xyz;
  let cE = mat[1].xyz;
  let d = rim - cPos;
  let rayLen = max(1.0, length(d));
  let theta = (f32(r) * TWO_PI) / f32(n);
  let cosA = max(1e-3, cos(cone_alpha_by_ray[rayIdx]));

  var bestWeight : f32 = 0.0;
  var bestValleyFrac : f32 = 1.0;
  var bestMidDist : f32 = rayLen;

  for (var k : u32 = 0u; k < neighborLimit; k = k + 1u) {
    let nb = knn_selected_by_sector[c * neighborLimit + k];
    if (nb < 0 || u32(nb) >= cityCount || u32(nb) == c) { continue; }
    let nbU = u32(nb);
    if (cone_alpha_by_ray[nbU * n] > FLAT_EPS) { continue; }
    let v = normalize(city_matrices[nbU][3].xyz);
    let dt = clamp(dot(u, v), -1.0, 1.0);
    let psi = acos(dt);
    if (psi <= 1e-6) { continue; }
    let tVec = v - dt * u;
    let phi = atan2(dot(tVec, cE), dot(tVec, cN));
    let dPhi = atan2(sin(theta - phi), cos(theta - phi));
    if (abs(dPhi) >= HALF_PI) { continue; }
    let w = cos(dPhi) * cos(dPhi);
    let distM = EARTH_R * psi;
    let valleyLen = (distM * 0.25) / cosA;
    if (valleyLen < rayLen && w > bestWeight) {
      bestWeight = w;
      bestValleyFrac = 1.0 - w * (1.0 - valleyLen / rayLen);
      bestMidDist = distM * 0.5;
    }
  }

  if (bestWeight > FLAT_EPS) {
    let valley = cPos + d * bestValleyFrac;
    let dirH = cN * cos(theta) + cE * sin(theta);
    let psiMid = bestMidDist / EARTH_R;
    let ridge = (u * cos(psiMid) + dirH * sin(psiMid)) * EARTH_R;
    mid_ring_ecef[rayIdx] = vec4<f32>(valley, 1.0);
    outer_ring_ecef[rayIdx] = vec4<f32>(mix(valley, ridge, bestWeight), 1.0);
  } else {
    mid_ring_ecef[rayIdx] = vec4<f32>(0.5 * (cPos + rim), 1.0);
    outer_ring_ecef[rayIdx] = vec4<f32>(rim, 1.0);
  }
}
