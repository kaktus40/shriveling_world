// Great-circle border raycast compute kernel for border-raycast-tpays (REQ-GEN-012).
// Fixed N = 360 (1 degree step), 1 thread per (cityIndex, degreeIndex) in city-major layout.

struct ContourMeta {
  offset : u32,
  size : u32,
}

@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read> city_contour_index : array<i32>;
@group(0) @binding(2) var<storage, read> contour_points : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> contour_meta : array<ContourMeta>;
@group(0) @binding(4) var<storage, read_write> t_pays_radians : array<f32>;

const TWO_PI : f32 = 6.28318530717958647692;
const INF_F32 : f32 = 1.0e+38;
const EPS : f32 = 1e-7;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let rayIdx = gid.x;
  let cityCount = arrayLength(&city_contour_index);
  let totalRays = cityCount * 360u;
  if (rayIdx >= totalRays) {
    return;
  }

  let c = rayIdx / 360u;
  let d = rayIdx % 360u;
  let contourIdx = city_contour_index[c];
  if (contourIdx < 0) {
    t_pays_radians[rayIdx] = INF_F32;
    return;
  }

  let cMeta = contour_meta[u32(contourIdx)];
  if (cMeta.size < 2u) {
    t_pays_radians[rayIdx] = INF_F32;
    return;
  }

  let mat = city_matrices[c];
  let north = mat[0].xyz;
  let east = mat[1].xyz;
  let uC = normalize(mat[3].xyz);

  let theta = (f32(d) * TWO_PI) / 360.0;
  let dir = cos(theta) * north + sin(theta) * east;
  let ngRaw = cross(uC, dir);
  let ngLen = length(ngRaw);
  if (ngLen <= EPS) {
    t_pays_radians[rayIdx] = INF_F32;
    return;
  }
  let nGc = ngRaw / ngLen;

  var minAngle : f32 = INF_F32;
  for (var e : u32 = 0u; e < cMeta.size; e = e + 1u) {
    let a = contour_points[cMeta.offset + e].xyz;
    let b = contour_points[cMeta.offset + ((e + 1u) % cMeta.size)].xyz;
    let ab = b - a;
    let denom = dot(ab, nGc);
    if (abs(denom) <= EPS) {
      continue;
    }
    let k = -dot(a, nGc) / denom;
    if (k < -1e-5 || k > 1.0 + 1e-5) {
      continue;
    }
    let pRaw = a + k * ab;
    let pLen = length(pRaw);
    if (pLen <= EPS) {
      continue;
    }
    let p = pRaw / pLen;
    if (dot(p, dir) <= 0.0) {
      continue;
    }
    let angle = atan2(length(cross(uC, p)), clamp(dot(uC, p), -1.0, 1.0));
    if (angle < minAngle) {
      minAngle = angle;
    }
  }

  t_pays_radians[rayIdx] = minAngle;
}
