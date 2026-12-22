#version 300 es
precision highp float;
precision highp isampler2D;

// Great-circle border raycast fragment shader for border-raycast-tpays (REQ-GEN-012).
// Pixel (degreeIndex d in 0..359, cityIndex c) outputs tPaysRadians in outColor.r.
uniform sampler2D u_cityMatrices;
uniform isampler2D u_cityContourIndex;
uniform sampler2D u_contourPoints;
uniform isampler2D u_contourMeta;

out vec4 outColor;

const float TWO_PI = 6.28318530717958647692;
const float INF_F32 = 1.0e+38;
const float EPS = 1e-6;

void main() {
  int d = int(gl_FragCoord.x);
  int c = int(gl_FragCoord.y);
  int contourIdx = texelFetch(u_cityContourIndex, ivec2(c, 0), 0).r;
  if (contourIdx < 0) {
    outColor = vec4(INF_F32, 0.0, 0.0, 1.0);
    return;
  }

  ivec2 meta = texelFetch(u_contourMeta, ivec2(contourIdx, 0), 0).rg;
  int offset = meta.r;
  int size = meta.g;
  if (size < 2) {
    outColor = vec4(INF_F32, 0.0, 0.0, 1.0);
    return;
  }

  vec3 north = texelFetch(u_cityMatrices, ivec2(0, c), 0).xyz;
  vec3 east = texelFetch(u_cityMatrices, ivec2(1, c), 0).xyz;
  vec3 uC = normalize(texelFetch(u_cityMatrices, ivec2(3, c), 0).xyz);

  float theta = (float(d) * TWO_PI) / 360.0;
  vec3 dir = cos(theta) * north + sin(theta) * east;
  vec3 ngRaw = cross(uC, dir);
  float ngLen = length(ngRaw);
  if (ngLen <= EPS) {
    outColor = vec4(INF_F32, 0.0, 0.0, 1.0);
    return;
  }
  vec3 nGc = ngRaw / ngLen;

  float minAngle = INF_F32;
  for (int e = 0; e < size; e += 1) {
    vec3 a = texelFetch(u_contourPoints, ivec2(offset + e, 0), 0).xyz;
    vec3 b = texelFetch(u_contourPoints, ivec2(offset + ((e + 1) % size), 0), 0).xyz;
    vec3 ab = b - a;
    float denom = dot(ab, nGc);
    if (abs(denom) <= EPS) {
      continue;
    }
    float k = -dot(a, nGc) / denom;
    if (k < -1e-5 || k > 1.0 + 1e-5) {
      continue;
    }
    vec3 pRaw = a + k * ab;
    float pLen = length(pRaw);
    if (pLen <= EPS) {
      continue;
    }
    vec3 p = pRaw / pLen;
    if (dot(p, dir) <= 0.0) {
      continue;
    }
    float angle = atan(length(cross(uC, p)), clamp(dot(uC, p), -1.0, 1.0));
    if (angle < minAngle) {
      minAngle = angle;
    }
  }

  outColor = vec4(minAngle, 0.0, 0.0, 1.0);
}
