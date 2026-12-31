// Projection-only cone vertex kernel for cone-projection (REQ-GEN-017).
// Covers all 7 canonical PROJECTION_IDS:
// 0 = globe, 1 = equirectangular, 2 = mercator, 3 = winkel,
// 4 = eckert, 5 = vanDerGrinten, 6 = conicEquidistant.
struct ConeProjParams {
  cityCount : u32,
  azimuthSampleCount : u32,
  startKind : u32,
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

const PI : f32 = 3.141592653589793;
const HALF_PI : f32 = 1.5707963267948966;
const ECKERT_CONST : f32 = 2.267508027238226;
const ECKERT_DELTA_CONST : f32 = 2.5707963267948966;

fn project_pt(p : vec3<f32>, kind : u32, R : f32) -> vec3<f32> {
  if (kind == 0u) {
    return p;
  }
  let r = max(1e-3, length(p));
  let lon = atan2(p.y, p.x);
  let lat = asin(clamp(p.z / r, -1.0, 1.0));
  let h = r - R;

  if (kind == 1u) {
    return vec3<f32>(R * lon, R * lat, h);
  }
  if (kind == 2u) {
    let clampedLat = clamp(lat, -1.4835, 1.4835);
    return vec3<f32>(R * lon, R * log(tan(0.7853981633974483 + clampedLat * 0.5)), h);
  }
  if (kind == 3u) {
    let cosPhi = cos(lat);
    let sinPhi = sin(lat);
    let alpha = acos(clamp(cosPhi * cos(lon * 0.5), -1.0, 1.0));
    let sincAlpha = select(sin(alpha) / alpha, 1.0, abs(alpha) < 1e-7);
    let x = (lon + (2.0 * cosPhi * sin(lon * 0.5)) / sincAlpha) * R * 0.5;
    let y = (lat + sinPhi / sincAlpha) * R * 0.5;
    return vec3<f32>(x, y, h);
  }
  if (kind == 4u) {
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
  if (kind == 5u) {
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
  if (kind == 6u) {
    let p1 = PI / 6.0;
    let p2 = PI / 3.0;
    let n = (cos(p1) - cos(p2)) / (p2 - p1);
    let G = cos(p1) / n + p1;
    let rho0 = G;
    let theta = n * lon;
    let rho = G - lat;
    return vec3<f32>(rho * sin(theta) * R, (rho0 - rho * cos(theta)) * R, h);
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
