struct SeamParams {
  cityCount: u32,
  azimuthCount: u32,
  neighborLimit: u32,
  kSelected: u32,
  restrictionMode: u32,
  ignoreEngulfed: u32,
  earthRadius: f32,
  _pad: u32,
};

@group(0) @binding(0) var<uniform> params: SeamParams;
@group(0) @binding(1) var<storage, read> cityMat: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> rawRimAlpha: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> knn: array<i32>;
@group(0) @binding(4) var<storage, read> tPays: array<f32>;
@group(0) @binding(5) var<storage, read_write> winners: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> seamWedges: array<vec4<f32>>;

const TWO_PI: f32 = 6.283185307179586;
const HALF_PI: f32 = 1.5707963267948966;

fn norm2Pi(a: f32) -> f32 {
  var r = a % TWO_PI;
  if (r < 0.0) { r += TWO_PI; }
  return r;
}

fn sampleTpays(c: u32, theta: f32) -> f32 {
  let deg = norm2Pi(theta) * (180.0 / 3.141592653589793);
  let i0 = u32(floor(deg)) % 360u;
  let i1 = (i0 + 1u) % 360u;
  let frac = deg - floor(deg);
  let base = c * 360u;
  let v0 = tPays[base + i0];
  let v1 = tPays[base + i1];
  if (v0 > 1e20 || v1 > 1e20) {
    return min(v0, v1);
  }
  return v0 + (v1 - v0) * frac;
}

fn moller(
  ox: f32, oy: f32, oz: f32,
  dx: f32, dy: f32, dz: f32,
  ax: f32, ay: f32, az: f32,
  bx: f32, by: f32, bz: f32,
  cx: f32, cy: f32, cz: f32,
) -> f32 {
  let e1x = bx - ax; let e1y = by - ay; let e1z = bz - az;
  let e2x = cx - ax; let e2y = cy - ay; let e2z = cz - az;
  let px = dy * e2z - dz * e2y;
  let py = dz * e2x - dx * e2z;
  let pz = dx * e2y - dy * e2x;
  let det = e1x * px + e1y * py + e1z * pz;
  if (abs(det) < 1e-12) { return 1e30; }
  let invDet = 1.0 / det;
  let tx = ox - ax; let ty = oy - ay; let tz = oz - az;
  let u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < -1e-6 || u > 1.0 + 1e-6) { return 1e30; }
  let qx = ty * e1z - tz * e1y;
  let qy = tz * e1x - tx * e1z;
  let qz = tx * e1y - ty * e1x;
  let v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < -1e-6 || u + v > 1.0 + 1e-6) { return 1e30; }
  let t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return select(1e30, t, t > 1e-5);
}

fn evalRayWinner(c: u32, theta: f32, alpha: f32, tRaw: f32) -> vec2<f32> {
  let N = params.azimuthCount;
  let mN = cityMat[c * 4u + 0u];
  let mE = cityMat[c * 4u + 1u];
  let mD = cityMat[c * 4u + 2u];
  let mO = cityMat[c * 4u + 3u];

  let cosA = cos(alpha);
  let sinA = sin(alpha);
  let vx = cosA * cos(theta);
  let vy = cosA * sin(theta);
  let vz = sinA;
  let dx = mN.x * vx + mE.x * vy + mD.x * vz;
  let dy = mN.y * vx + mE.y * vy + mD.y * vz;
  let dz = mN.z * vx + mE.z * vy + mD.z * vz;

  var bestT = tRaw;
  var targetId: f32 = -1.0;

  let useBorder = params.restrictionMode == 2u || params.restrictionMode == 3u;
  if (useBorder) {
    let tp = sampleTpays(c, theta);
    if (tp < 1e20 && tp < HALF_PI + alpha) {
      let vi = (params.earthRadius * sin(tp)) / max(1e-6, cos(tp - alpha));
      if (vi < bestT) {
        bestT = vi;
        targetId = -2.0;
      }
    }
  }

  let useCones = params.restrictionMode == 1u || params.restrictionMode == 3u;
  if (useCones) {
    let kMax = min(params.neighborLimit, params.kSelected);
    let kBase = c * params.neighborLimit;
    for (var k: u32 = 0u; k < kMax; k += 1u) {
      let nbI = knn[kBase + k];
      if (nbI < 0 || u32(nbI) == c) { continue; }
      let nb = u32(nbI);
      let nbN = cityMat[nb * 4u + 0u];
      let nbE = cityMat[nb * 4u + 1u];
      let nbO = cityMat[nb * 4u + 3u];

      let nbRimBase = nb * N;
      let r0 = rawRimAlpha[nbRimBase].xyz;
      let coneL = length(r0 - nbO.xyz);
      let l2 = coneL * coneL * 1.0001;
      let w = mO.xyz - nbO.xyz;
      let wN = dot(w, nbN.xyz);
      let wE = dot(w, nbE.xyz);
      let dN = dx * nbN.x + dy * nbN.y + dz * nbN.z;
      let dE = dx * nbE.x + dy * nbE.y + dz * nbE.z;
      let a2 = dN * dN + dE * dE;
      let b2 = 2.0 * (wN * dN + wE * dE);
      let c2 = wN * wN + wE * wE - l2;

      var tEnter: f32 = 0.0;
      var tExit: f32 = coneL;
      if (a2 > 1e-12) {
        let disc = b2 * b2 - 4.0 * a2 * c2;
        if (disc < 0.0) { continue; }
        let sq = sqrt(disc);
        tEnter = max(0.0, (-b2 - sq) / (2.0 * a2));
        tExit = min(coneL, (-b2 + sq) / (2.0 * a2));
        if (tExit < tEnter) { continue; }
      }

      let aN = wN + tEnter * dN;
      let aE = wE + tEnter * dE;
      let bN = wN + tExit * dN;
      let bE = wE + tExit * dE;
      let nF = f32(N);
      let fA = u32(floor((norm2Pi(atan2(aE, aN)) * nF) / TWO_PI)) % N;
      let fB = u32(floor((norm2Pi(atan2(bE, bN)) * nF) / TWO_PI)) % N;
      let cross2d = aN * bE - aE * bN;
      var startF: u32 = 0u;
      var span: u32 = 0u;
      if (cross2d >= 0.0) {
        startF = (fA + N - 1u) % N;
        span = min(N, ((fB + N - fA) % N) + 3u);
      } else {
        startF = (fB + N - 1u) % N;
        span = min(N, ((fA + N - fB) % N) + 3u);
      }

      for (var step: u32 = 0u; step < span; step += 1u) {
        let f = (startF + step) % N;
        if (params.ignoreEngulfed != 0u && alpha + 1e-4 < rawRimAlpha[nbRimBase + f].w) {
          continue;
        }
        let fNext = (f + 1u) % N;
        let r1 = rawRimAlpha[nbRimBase + f].xyz;
        let r2 = rawRimAlpha[nbRimBase + fNext].xyz;
        let t = moller(
          mO.x, mO.y, mO.z, dx, dy, dz,
          nbO.x, nbO.y, nbO.z, r1.x, r1.y, r1.z, r2.x, r2.y, r2.z,
        );
        if (t < bestT) {
          bestT = t;
          targetId = f32(nb);
        }
      }
    }
  }
  return vec2<f32>(bestT, targetId);
}

@compute @workgroup_size(64)
fn pass1_winners(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let N = params.azimuthCount;
  if (idx >= params.cityCount * N) { return; }
  let c = idx / N;
  let r = idx % N;
  if (params.restrictionMode == 0u) {
    winners[idx] = vec4<f32>(0.0, -1.0, 0.0, 0.0);
    return;
  }
  let mO = cityMat[c * 4u + 3u].xyz;
  let rim = rawRimAlpha[idx];
  let tRaw = max(1.0, length(rim.xyz - mO));
  let theta = (f32(r) * TWO_PI) / f32(N);
  let w = evalRayWinner(c, theta, rim.w, tRaw);
  winners[idx] = vec4<f32>(w.x, w.y, tRaw, 0.0);
}

@compute @workgroup_size(64)
fn pass2_seams(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let N = params.azimuthCount;
  if (idx >= params.cityCount * N) { return; }
  let c = idx / N;
  let r = idx % N;
  if (params.restrictionMode == 0u) {
    seamWedges[idx] = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    return;
  }
  let rNext = (r + 1u) % N;
  let i0 = c * N + r;
  let i1 = c * N + rNext;
  let w0 = winners[i0];
  let w1 = winners[i1];
  let t0 = i32(round(w0.y));
  let t1 = i32(round(w1.y));

  let isBorderStep = (t0 == -2 && t1 == -2 && abs(w0.x - w1.x) > params.earthRadius * 0.005);
  if (t0 == -1 || t1 == -1 || (t0 == t1 && !isBorderStep)) {
    seamWedges[idx] = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    return;
  }

  var lo = (f32(r) * TWO_PI) / f32(N);
  var hi = (f32(r + 1u) * TWO_PI) / f32(N);
  let alphaMid = 0.5 * (rawRimAlpha[i0].w + rawRimAlpha[i1].w);
  let tRawMid = 0.5 * (w0.z + w1.z);

  var bestMidT = tRawMid;
  var bestMidTheta = 0.5 * (lo + hi);
  if (isBorderStep) {
    let res = evalRayWinner(c, bestMidTheta, alphaMid, tRawMid);
    bestMidT = res.x;
  } else {
    for (var it: u32 = 0u; it < 10u; it += 1u) {
      let mid = 0.5 * (lo + hi);
      let res = evalRayWinner(c, mid, alphaMid, tRawMid);
      bestMidTheta = mid;
      bestMidT = res.x;
      if (i32(round(res.y)) == t0) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
  }

  let mN = cityMat[c * 4u + 0u].xyz;
  let mE = cityMat[c * 4u + 1u].xyz;
  let mD = cityMat[c * 4u + 2u].xyz;
  let mO = cityMat[c * 4u + 3u].xyz;
  let cosA = cos(alphaMid);
  let sinA = sin(alphaMid);
  let vx = cosA * cos(bestMidTheta);
  let vy = cosA * sin(bestMidTheta);
  let vz = sinA;
  let dir = mN * vx + mE * vy + mD * vz;
  let p = mO + dir * bestMidT;
  seamWedges[idx] = vec4<f32>(p.x, p.y, p.z, 1.0);
}
