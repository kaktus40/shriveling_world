// Spherical damped MDS relaxation kernel (REQ-GEN-028):
// Updates unpinned city unit directions on the sphere toward GTS target angles
// `targetTheta = min(0.85 * pi, origTheta * (vMax / speed))`.
struct LinkEdge {
  nb : u32,
  targetTheta : f32,
};

@group(0) @binding(0) var<storage, read> cur_dirs_in : array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> link_ranges : array<vec2<u32>>;
@group(0) @binding(2) var<storage, read> link_edges : array<LinkEdge>;
@group(0) @binding(3) var<storage, read> pinned_mask : array<u32>;
@group(0) @binding(4) var<storage, read_write> cur_dirs_out : array<vec4<f32>>;

const STEP : f32 = 0.25;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  let cityCount = arrayLength(&cur_dirs_in);
  if (i >= cityCount) { return; }

  let iDir = cur_dirs_in[i].xyz;
  if (pinned_mask[i] != 0u) {
    cur_dirs_out[i] = vec4<f32>(iDir, 1.0);
    return;
  }

  let range = link_ranges[i];
  let start = range.x;
  let count = range.y;
  if (count == 0u) {
    cur_dirs_out[i] = vec4<f32>(iDir, 1.0);
    return;
  }

  var grad = vec3<f32>(0.0);
  var wSum : f32 = 0.0;

  for (var k : u32 = 0u; k < count; k = k + 1u) {
    let edge = link_edges[start + k];
    let jDir = cur_dirs_in[edge.nb].xyz;
    let cDot = clamp(dot(iDir, jDir), -1.0, 1.0);
    let curTheta = acos(cDot);
    if (curTheta < 1e-6) { continue; }

    var tVec = iDir - cDot * jDir;
    let tLen = max(1e-6, length(tVec));
    tVec = tVec / tLen;

    let desired = jDir * cos(edge.targetTheta) + tVec * sin(edge.targetTheta);
    grad = grad + (desired - iDir);
    wSum = wSum + 1.0;
  }

  if (wSum > 0.0) {
    let updated = normalize(iDir + (STEP / wSum) * grad);
    cur_dirs_out[i] = vec4<f32>(updated, 1.0);
  } else {
    cur_dirs_out[i] = vec4<f32>(iDir, 1.0);
  }
}
