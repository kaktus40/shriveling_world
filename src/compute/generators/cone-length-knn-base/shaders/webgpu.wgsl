// Option A fused-stream compute kernels for cone-length-knn-base (REQ-GEN-008):
// 1. `compute_tile_metrics`: streams (origin_in_tile, dest) pairs from `city_matrices`
//    into an ephemeral tile workspace (no persistent C^2 table).
// 2. `compact_tile_spiral`: reduces `max_theta` per origin and performs 36-sector
//    spiral selection ordered by (distanceRadians asc, azimuthBits asc, destIndex asc).

struct KnnParams {
  cityCount : u32,
  neighborLimit : u32,
  maxSectors : u32,
  tileStart : u32,
  tileCount : u32,
  _pad0 : u32,
  _pad1 : u32,
  _pad2 : u32,
}

struct PairMetric {
  theta : f32,
  azBits : u32,
  sector : u32,
  valid : u32,
}

@group(0) @binding(0) var<storage, read> city_matrices : array<mat4x4<f32>>;
@group(0) @binding(1) var<storage, read> params : KnnParams;
@group(0) @binding(2) var<storage, read_write> tile_metrics : array<PairMetric>;
@group(0) @binding(3) var<storage, read_write> knn_base_pool : array<i32>;
@group(0) @binding(4) var<storage, read_write> max_theta_out : array<f32>;

const PI : f32 = 3.14159265358979323846;
const TWO_PI : f32 = 6.28318530717958647692;
const UINT32_SCALE : f32 = 4294967296.0;

fn normalize_az_2pi(az : f32) -> f32 {
  var m = az % TWO_PI;
  if (m < 0.0) {
    m = m + TWO_PI;
  }
  if (m >= TWO_PI) {
    m = 0.0;
  }
  return m;
}

@compute @workgroup_size(64)
fn compute_tile_metrics(@builtin(global_invocation_id) gid : vec3<u32>) {
  let idx = gid.x;
  let total = params.tileCount * params.cityCount;
  if (idx >= total) {
    return;
  }

  let localOrigin = idx / params.cityCount;
  let dest = idx % params.cityCount;
  let origin = params.tileStart + localOrigin;

  if (origin >= params.cityCount || dest == origin) {
    tile_metrics[idx] = PairMetric(0.0, 0u, 0u, 0u);
    return;
  }

  let mO = city_matrices[origin];
  let mD = city_matrices[dest];
  let uO = normalize(mO[3].xyz);
  let uD = normalize(mD[3].xyz);

  let d = clamp(dot(uO, uD), -1.0, 1.0);
  let theta = atan2(length(cross(uO, uD)), d);

  let north = mO[0].xyz;
  let east = mO[1].xyz;
  let t = uD - d * uO;
  let az = normalize_az_2pi(atan2(dot(east, t), dot(north, t)));
  let azBits = u32(min(4294967295.0, max(0.0, floor((az / TWO_PI) * UINT32_SCALE))));
  let sector = min(params.maxSectors - 1u, u32(floor((az * f32(params.maxSectors)) / TWO_PI)));

  tile_metrics[idx] = PairMetric(theta, azBits, sector, 1u);
}

@compute @workgroup_size(64)
fn compact_tile_spiral(@builtin(global_invocation_id) gid : vec3<u32>) {
  let localOrigin = gid.x;
  if (localOrigin >= params.tileCount) {
    return;
  }
  let origin = params.tileStart + localOrigin;
  if (origin >= params.cityCount) {
    return;
  }

  let rowBase = localOrigin * params.cityCount;
  var maxTheta : f32 = 0.0;
  for (var d : u32 = 0u; d < params.cityCount; d = d + 1u) {
    let m = tile_metrics[rowBase + d];
    if (m.valid != 0u && m.theta > maxTheta) {
      maxTheta = m.theta;
    }
  }
  max_theta_out[origin] = maxTheta;

  let outBase = origin * params.neighborLimit;
  var collected : u32 = 0u;

  // Spiral round-robin: each turn takes the nearest unselected candidate in sector s.
  // Mark selected entries in the ephemeral tile buffer by setting valid = 0.
  while (collected < params.neighborLimit) {
    var addedInTurn = false;
    for (var s : u32 = 0u; s < params.maxSectors; s = s + 1u) {
      if (collected >= params.neighborLimit) {
        break;
      }
      var bestDest : i32 = -1;
      var bestTheta : f32 = 1e30;
      var bestAzBits : u32 = 0xffffffffu;

      for (var d : u32 = 0u; d < params.cityCount; d = d + 1u) {
        let m = tile_metrics[rowBase + d];
        if (m.valid == 0u || m.sector != s) {
          continue;
        }
        var better = false;
        if (bestDest < 0) {
          better = true;
        } else if (m.theta < bestTheta) {
          better = true;
        } else if (m.theta == bestTheta) {
          if (m.azBits < bestAzBits) {
            better = true;
          } else if (m.azBits == bestAzBits && i32(d) < bestDest) {
            better = true;
          }
        }
        if (better) {
          bestDest = i32(d);
          bestTheta = m.theta;
          bestAzBits = m.azBits;
        }
      }

      if (bestDest >= 0) {
        knn_base_pool[outBase + collected] = bestDest;
        tile_metrics[rowBase + u32(bestDest)].valid = 0u;
        collected = collected + 1u;
        addedInTurn = true;
      }
    }
    if (!addedInTurn) {
      break;
    }
  }
}
