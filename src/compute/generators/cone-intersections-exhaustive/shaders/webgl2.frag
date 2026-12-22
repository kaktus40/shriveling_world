#version 300 es
precision highp float;
precision highp isampler2D;

uniform sampler2D u_cityMatrices;
uniform sampler2D u_rawConeRimEcef;
uniform isampler2D u_knnSelectedBySector;
uniform int u_cityCount;
uniform int u_azimuthCount;
uniform int u_neighborLimit;

out vec4 outColor;

const float INF_F32 = 1.0e+38;
const float EPS = 1e-6;
const float BARY_EPS = 1e-5;

float mollerTrumbore(vec3 o, vec3 d, vec3 v0, vec3 v1, vec3 v2) {
  vec3 e1 = v1 - v0;
  vec3 e2 = v2 - v0;
  vec3 p = cross(d, e2);
  float det = dot(e1, p);
  if (abs(det) <= EPS) return INF_F32;
  float invDet = 1.0 / det;
  vec3 tVec = o - v0;
  float u = dot(tVec, p) * invDet;
  if (u < -BARY_EPS || u > 1.0 + BARY_EPS) return INF_F32;
  vec3 q = cross(tVec, e1);
  float v = dot(d, q) * invDet;
  if (v < -BARY_EPS || u + v > 1.0 + BARY_EPS) return INF_F32;
  float t = dot(e2, q) * invDet;
  return t > 1e-3 ? t : INF_F32;
}

void main() {
  int r = int(gl_FragCoord.x);
  int c = int(gl_FragCoord.y);
  vec3 o = texelFetch(u_cityMatrices, ivec2(3, c), 0).xyz;
  vec3 rim = texelFetch(u_rawConeRimEcef, ivec2(r, c), 0).xyz;
  vec3 d = normalize(rim - o);
  float bestT = INF_F32;

  for (int k = 0; k < u_neighborLimit; k += 1) {
    int nb = texelFetch(u_knnSelectedBySector, ivec2(k, c), 0).r;
    if (nb < 0 || nb >= u_cityCount || nb == c) continue;
    vec3 v0 = texelFetch(u_cityMatrices, ivec2(3, nb), 0).xyz;
    for (int f = 0; f < u_azimuthCount; f += 1) {
      vec3 v1 = texelFetch(u_rawConeRimEcef, ivec2(f, nb), 0).xyz;
      vec3 v2 = texelFetch(u_rawConeRimEcef, ivec2((f + 1) % u_azimuthCount, nb), 0).xyz;
      float t = mollerTrumbore(o, d, v0, v1, v2);
      if (t < bestT) bestT = t;
    }
  }

  outColor = vec4(bestT, 0.0, 0.0, 1.0);
}
