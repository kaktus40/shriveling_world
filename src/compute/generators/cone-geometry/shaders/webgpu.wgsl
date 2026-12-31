struct Params {
  cityCount: u32,
  azimuthCount: u32,
  restrictionMode: u32, // 0=raw, 1=cones-only, 2=countries-only, 3=countries-and-cones
  earthRadiusMeters: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> cityPos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> rawRimAlpha: array<vec4<f32>>; // xyz=rawRim, w=alpha
@group(0) @binding(3) var<storage, read> tConesMeters: array<f32>;
@group(0) @binding(4) var<storage, read> tPaysRadians: array<f32>;
@group(0) @binding(5) var<storage, read_write> outFinalEcef: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> outUvs: array<vec2<f32>>;

const TWO_PI: f32 = 6.283185307179586;
const PI: f32 = 3.141592653589793;
const HALF_PI: f32 = 1.5707963267948966;
const INF_F32: f32 = 1e30;

fn sampleTpays(c: u32, r: u32, N: u32) -> f32 {
  let fIdx = (f32(r) / f32(N)) * 72.0;
  let i0 = u32(floor(fIdx)) % 72u;
  let i1 = (i0 + 1u) % 72u;
  let frac = fIdx - floor(fIdx);
  let base = c * 72u;
  let v0 = tPaysRadians[base + i0];
  let v1 = tPaysRadians[base + i1];
  let ok0 = v0 < 1e20;
  let ok1 = v1 < 1e20;
  if (!ok0 && !ok1) { return INF_F32; }
  if (!ok0) { return v1; }
  if (!ok1) { return v0; }
  return v0 + (v1 - v0) * frac;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let totalRays = params.cityCount * params.azimuthCount;
  let rayIdx = gid.x;
  if (rayIdx >= totalRays) { return; }

  let c = rayIdx / params.azimuthCount;
  let r = rayIdx - c * params.azimuthCount;
  let s = cityPos[c].xyz;
  let ra = rawRimAlpha[rayIdx];
  let d = ra.xyz - s;
  let tRawLen = length(d);
  let tRaw = select(1.0, tRawLen, tRawLen > 0.0);
  let u = d / tRaw;
  let alpha = ra.w;

  let tPays = sampleTpays(c, r, params.azimuthCount);
  var vi: f32 = INF_F32;
  if (tPays < 1e20 && tPays < HALF_PI + alpha) {
    let denom = cos(tPays - alpha);
    if (abs(denom) > 1e-7) {
      vi = (params.earthRadiusMeters * sin(tPays)) / denom;
    }
  }

  let rawTCone = tConesMeters[rayIdx];
  let tCone = select(INF_F32, rawTCone, rawTCone >= 0.0 && rawTCone < 1e20);

  var tEff = tRaw;
  if (params.restrictionMode == 1u) {
    tEff = min(tRaw, tCone);
  } else if (params.restrictionMode == 2u) {
    tEff = min(tRaw, vi);
  } else if (params.restrictionMode == 3u) {
    tEff = min(tRaw, min(tCone, vi));
  }

  let fPos = s + u * tEff;
  outFinalEcef[rayIdx] = vec4<f32>(fPos, 1.0);

  let fLen = max(1e-7, length(fPos));
  let lon = atan2(fPos.y, fPos.x);
  let lat = asin(clamp(fPos.z / fLen, -1.0, 1.0));
  outUvs[rayIdx] = vec2<f32>(0.5 + lon / TWO_PI, 0.5 - lat / PI);
}
