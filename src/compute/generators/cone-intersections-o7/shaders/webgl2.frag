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
const float TWO_PI = 6.28318530717958647692;
const float EPS = 1e-6;
const float BARY_EPS = 1e-5;

float normalizeAz2Pi(float az) {
  float m = mod(az, TWO_PI);
  if (m < 0.0) m += TWO_PI;
  if (m >= TWO_PI) m = 0.0;
  return m;
}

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
  vec4 rimSelf = texelFetch(u_rawConeRimEcef, ivec2(r, c), 0);
  vec3 d = normalize(rimSelf.xyz - o);
  float selfAlpha = rimSelf.w;
  float bestT = INF_F32;

  for (int k = 0; k < u_neighborLimit; k += 1) {
    int nb = texelFetch(u_knnSelectedBySector, ivec2(k, c), 0).r;
    if (nb < 0 || nb >= u_cityCount || nb == c) continue;
    vec3 nbN = texelFetch(u_cityMatrices, ivec2(0, nb), 0).xyz;
    vec3 nbE = texelFetch(u_cityMatrices, ivec2(1, nb), 0).xyz;
    vec3 v0 = texelFetch(u_cityMatrices, ivec2(3, nb), 0).xyz;

    float coneL = length(texelFetch(u_rawConeRimEcef, ivec2(0, nb), 0).xyz - v0);
    float l2 = coneL * coneL * 1.0001;

    vec3 w = o - v0;
    if (selfAlpha <= 1e-4) {
      float dDotW = -dot(d, w);
      if (dDotW > 1e-6) {
        float tVor = 0.5 * dot(w, w) / dDotW;
        if (tVor < bestT) bestT = tVor;
      }
      continue;
    }
    float wN = dot(w, nbN), wE = dot(w, nbE);
    float dN = dot(d, nbN), dE = dot(d, nbE);

    float a2 = dN * dN + dE * dE;
    float b2 = 2.0 * (wN * dN + wE * dE);
    float c2 = wN * wN + wE * wE - l2;

    float tEnter = 0.0;
    float tExit = coneL;
    if (a2 > 1e-12) {
      float disc = b2 * b2 - 4.0 * a2 * c2;
      if (disc < 0.0) continue;
      float sqrtD = sqrt(disc);
      tEnter = max(0.0, (-b2 - sqrtD) / (2.0 * a2));
      tExit = min(coneL, (-b2 + sqrtD) / (2.0 * a2));
      if (tExit < tEnter) continue;
    }

    float aN = wN + tEnter * dN, aE = wE + tEnter * dE;
    float bN = wN + tExit * dN, bE = wE + tExit * dE;
    float phiA = normalizeAz2Pi(atan(aE, aN));
    float phiB = normalizeAz2Pi(atan(bE, bN));
    int fA = int(floor((phiA * float(u_azimuthCount)) / TWO_PI)) % u_azimuthCount;
    int fB = int(floor((phiB * float(u_azimuthCount)) / TWO_PI)) % u_azimuthCount;

    float cross2d = aN * bE - aE * bN;
    int startF = 0;
    int span = 0;
    if (cross2d >= 0.0) {
      startF = (fA - 1 + u_azimuthCount) % u_azimuthCount;
      span = min(u_azimuthCount, ((fB - fA + u_azimuthCount) % u_azimuthCount) + 3);
    } else {
      startF = (fB - 1 + u_azimuthCount) % u_azimuthCount;
      span = min(u_azimuthCount, ((fA - fB + u_azimuthCount) % u_azimuthCount) + 3);
    }

    for (int step = 0; step < span; step += 1) {
      int f = (startF + step) % u_azimuthCount;
      vec4 rim1 = texelFetch(u_rawConeRimEcef, ivec2(f, nb), 0);
      float nbAlpha = rim1.w;
      if (selfAlpha + 1e-4 < nbAlpha || (nbAlpha <= 1e-4 && selfAlpha > 1e-4)) {
        continue;
      }
      vec3 v1 = rim1.xyz;
      vec3 v2 = texelFetch(u_rawConeRimEcef, ivec2((f + 1) % u_azimuthCount, nb), 0).xyz;
      float t = mollerTrumbore(o, d, v0, v1, v2);
      if (t < bestT) bestT = t;
    }
  }

  outColor = vec4(bestT, 0.0, 0.0, 1.0);
}
