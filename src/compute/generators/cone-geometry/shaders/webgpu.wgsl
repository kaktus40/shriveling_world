// Cone restriction + equirectangular UV kernel for cone-geometry (REQ-GEN-017).
struct ConeGeomParams {
  cityCount : u32,
  azimuthSampleCount : u32,
  restrictionMode : u32, // 0=raw, 1=cones-only, 2=countries-only, 3=countries-and-cones
  _pad : u32,
  earthRadiusMeters : f32,
  _pad1 : f32,
  _pad2 : f32,
  _pad3 : f32,
}

@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read> raw_cone_rim_ecef : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> cone_alpha_by_ray : array<f32>;
@group(0) @binding(3) var<storage, read> t_cones_meters : array<f32>;
@group(0) @binding(4) var<storage, read> t_pays_radians : array<f32>;
@group(0) @binding(5) var<storage, read> params : ConeGeomParams;
@group(0) @binding(6) var<storage, read_write> cone_final_ecef : array<vec4<f32>>;
@group(0) @binding(7) var<storage, read_write> cone_uvs : array<vec2<f32>>;

const PI : f32 = 3.14159265358979323846;
const TWO_PI : f32 = 6.28318530717958647692;
const HALF_PI : f32 = 1.57079632679489661923;
const INF_F32 : f32 = 1.0e+38;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let rayIdx = gid.x;
  let total = params.cityCount * params.azimuthSampleCount;
  if (rayIdx >= total) {
    return;
  }

  let c = rayIdx / params.azimuthSampleCount;
  let r = rayIdx % params.azimuthSampleCount;
  let summit = city_matrices[c][3].xyz;
  let rawRim = raw_cone_rim_ecef[rayIdx].xyz;
  let diff = rawRim - summit;
  let tRaw = max(1e-3, length(diff));
  let dir = diff / tRaw;

  let alpha = cone_alpha_by_ray[rayIdx];
  let stride = 360u / params.azimuthSampleCount;
  let degIdx = (r * stride) % 360u;
  let tPays = t_pays_radians[c * 360u + degIdx];

  var vi : f32 = INF_F32;
  if (tPays < 1e30 && tPays < HALF_PI + alpha) {
    vi = (params.earthRadiusMeters * sin(tPays)) / cos(tPays - alpha);
  }
  let tCone = t_cones_meters[rayIdx];

  var tEff : f32 = tRaw;
  if (params.restrictionMode == 1u) {
    tEff = min(tRaw, tCone);
  } else if (params.restrictionMode == 2u) {
    tEff = min(tRaw, vi);
  } else if (params.restrictionMode == 3u) {
    tEff = min(tRaw, min(tCone, vi));
  }

  let finalPos = summit + dir * tEff;
  cone_final_ecef[rayIdx] = vec4<f32>(finalPos, 1.0);

  let fLen = max(1e-3, length(finalPos));
  let lon = atan2(finalPos.y, finalPos.x);
  let lat = asin(clamp(finalPos.z / fLen, -1.0, 1.0));
  cone_uvs[rayIdx] = vec2<f32>(0.5 + lon / TWO_PI, 0.5 - lat / PI);
}
