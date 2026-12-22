// country-projection WebGPU compute kernel (REQ-GEN-022, stage 2)
// Projection-only pass: mixes start/end projections from [lonRad, latRad, heightMeters].
// Country UVs are computed once in country-tessellation and never modified here.

struct Params {
  vertexCount: u32,
  startMode: u32, // 0 = globe, 1 = equirectangular
  endMode: u32,   // 0 = globe, 1 = equirectangular
  blendT: f32,
  earthRadius: f32,
}

@group(0) @binding(0) var<storage, read> countryExtrudedLonLat: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read_write> countryVertices: array<f32>;
@group(0) @binding(2) var<uniform> params: Params;

fn projectPoint(lon: f32, lat: f32, h: f32, mode: u32, R: f32) -> vec3<f32> {
  if (mode == 1u) {
    return vec3<f32>(R * lon, R * lat, h);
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
