// country-projection WebGPU compute kernel (REQ-GEN-022, stage 2)
// Projection-only pass: mixes start/end projections from [lonRad, latRad, heightMeters].
// Covers all 7 PROJECTION_IDS: 0=globe, 1=equirectangular, 2=mercator, 3=winkel,
// 4=eckert, 5=vanDerGrinten, 6=conicEquidistant.

struct Params {
  vertexCount: u32,
  startMode: u32,
  endMode: u32,
  blendT: f32,
  earthRadius: f32,
}

@group(0) @binding(0) var<storage, read> countryExtrudedLonLat: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read_write> countryVertices: array<f32>;
@group(0) @binding(2) var<uniform> params: Params;

const PI: f32 = 3.141592653589793;
const HALF_PI: f32 = 1.5707963267948966;
const ECKERT_CONST: f32 = 2.267508027238226;
const ECKERT_DELTA_CONST: f32 = 2.5707963267948966;

fn projectPoint(lon: f32, lat: f32, h: f32, mode: u32, R: f32) -> vec3<f32> {
  if (mode == 1u) {
    return vec3<f32>(R * lon, R * lat, h);
  }
  if (mode == 2u) {
    let clampedLat = clamp(lat, -1.4835, 1.4835);
    return vec3<f32>(R * lon, R * log(tan(0.7853981633974483 + clampedLat * 0.5)), h);
  }
  if (mode == 3u) {
    let cosPhi = cos(lat);
    let sinPhi = sin(lat);
    let alpha = acos(clamp(cosPhi * cos(lon * 0.5), -1.0, 1.0));
    let sincAlpha = select(sin(alpha) / alpha, 1.0, abs(alpha) < 1e-7);
    let x = (lon + (2.0 * cosPhi * sin(lon * 0.5)) / sincAlpha) * R * 0.5;
    let y = (lat + sinPhi / sincAlpha) * R * 0.5;
    return vec3<f32>(x, y, h);
  }
  if (mode == 4u) {
    var theta = lat;
    for (var i = 0; i < 20; i = i + 1) {
      let denom = 1.0 + cos(theta);
      if (abs(denom) < 1e-7) {
        break;
      }
      theta = theta - (theta + sin(theta) - ECKERT_DELTA_CONST * sin(lat)) / denom;
    }
    return vec3<f32>(
      (lon * (1.0 + cos(theta)) * R) / ECKERT_CONST,
      (2.0 * theta * R) / ECKERT_CONST,
      h,
    );
  }
  if (mode == 5u) {
    let absLat = abs(lat);
    let theta = asin(min(1.0, (2.0 * absLat) / PI));
    if (abs(lon) < 1e-6 || abs(theta - HALF_PI) < 1e-6) {
      return vec3<f32>(0.0, sign(lat) * PI * R * tan(theta * 0.5), h);
    }
    if (absLat < 1e-6) {
      return vec3<f32>(lon * R, 0.0, h);
    }
    let A = 0.5 * abs(PI / lon - lon / PI);
    let sinT = sin(theta);
    let cosT = cos(theta);
    let G = cosT / (sinT + cosT - 1.0);
    let P = G * (2.0 / sinT - 1.0);
    let AA = A * A;
    let PP = P * P;
    let Q = AA + G;
    let denom = PP + AA;
    let b = A * (G - PP);
    let xTerm = max(0.0, b * b - denom * (G * G - PP));
    let yTerm = max(0.0, (AA + 1.0) * denom - Q * Q);
    let x = (sign(lon) * PI * R * (b + sqrt(xTerm))) / denom;
    let y = (sign(lat) * PI * R * abs(P * Q - A * sqrt(yTerm))) / denom;
    return vec3<f32>(x, y, h);
  }
  if (mode == 6u) {
    let p1 = PI / 6.0;
    let p2 = PI / 3.0;
    let n = (cos(p1) - cos(p2)) / (p2 - p1);
    let G = cos(p1) / n + p1;
    let rho0 = G;
    let theta = n * lon;
    let rho = G - lat;
    return vec3<f32>(rho * sin(theta) * R, (rho0 - rho * cos(theta)) * R, h);
  }
  let r = R + h;
  let cosLat = cos(lat);
  return vec3<f32>(r * cosLat * cos(lon), r * cosLat * sin(lon), r * sin(lat));
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= params.vertexCount) {
    return;
  }
  let v = countryExtrudedLonLat[idx];
  let s = projectPoint(v.x, v.y, v.z, params.startMode, params.earthRadius);
  var p = s;
  if (params.blendT > 0.0 && params.startMode != params.endMode) {
    let e = projectPoint(v.x, v.y, v.z, params.endMode, params.earthRadius);
    p = mix(s, e, params.blendT);
  }
  let outBase = idx * 3u;
  countryVertices[outBase + 0u] = p.x;
  countryVertices[outBase + 1u] = p.y;
  countryVertices[outBase + 2u] = p.z;
}
