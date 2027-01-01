#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_cityMat;
uniform sampler2D u_rawRimAlpha;
uniform isampler2D u_knn;
uniform sampler2D u_tPays;
uniform sampler2D u_winners;

uniform int u_pass;
uniform int u_cityCount;
uniform int u_azimuthCount;
uniform int u_neighborLimit;
uniform int u_kSelected;
uniform int u_restrictionMode;
uniform int u_ignoreEngulfed;
uniform float u_earthRadius;

out vec4 outColor;

const float TWO_PI = 6.283185307179586;
const float HALF_PI = 1.5707963267948966;

float norm2Pi(float a) {
  float r = mod(a, TWO_PI);
  return r < 0.0 ? r + TWO_PI : r;
}

float fetchTpaysAt(int c, int idx) {
  int texel = idx / 4;
  int comp = idx - texel * 4;
  vec4 v = texelFetch(u_tPays, ivec2(texel, c), 0);
  if (comp == 0) return v.x;
  if (comp == 1) return v.y;
  if (comp == 2) return v.z;
  return v.w;
}

float sampleTpays(int c, float theta) {
  float deg = norm2Pi(theta) * (180.0 / 3.141592653589793);
  int i0 = int(floor(deg)) % 360;
  int i1 = (i0 + 1) % 360;
  float frac = deg - floor(deg);
  float v0 = fetchTpaysAt(c, i0);
  float v1 = fetchTpaysAt(c, i1);
  if (v0 > 1e20 || v1 > 1e20) return min(v0, v1);
  return v0 + (v1 - v0) * frac;
}

float moller(
  vec3 o, vec3 d, vec3 a, vec3 b, vec3 c
) {
  vec3 e1 = b - a;
  vec3 e2 = c - a;
  vec3 p = cross(d, e2);
  float det = dot(e1, p);
  if (abs(det) < 1e-12) return 1e30;
  float invDet = 1.0 / det;
  vec3 tv = o - a;
  float u = dot(tv, p) * invDet;
  if (u < -1e-6 || u > 1.0 + 1e-6) return 1e30;
  vec3 q = cross(tv, e1);
  float v = dot(d, q) * invDet;
  if (v < -1e-6 || u + v > 1.0 + 1e-6) return 1e30;
  float t = dot(e2, q) * invDet;
  return t > 1e-5 ? t : 1e30;
}

vec2 evalRayWinner(int c, float theta, float alpha, float tRaw) {
  int N = u_azimuthCount;
  vec3 mN = texelFetch(u_cityMat, ivec2(0, c), 0).xyz;
  vec3 mE = texelFetch(u_cityMat, ivec2(1, c), 0).xyz;
  vec3 mD = texelFetch(u_cityMat, ivec2(2, c), 0).xyz;
  vec3 mO = texelFetch(u_cityMat, ivec2(3, c), 0).xyz;

  float cosA = cos(alpha);
  float sinA = sin(alpha);
  vec3 d = mN * (cosA * cos(theta)) + mE * (cosA * sin(theta)) + mD * sinA;

  float bestT = tRaw;
  float targetId = -1.0;

  if (u_restrictionMode == 2 || u_restrictionMode == 3) {
    float tp = sampleTpays(c, theta);
    if (tp < 1e20 && tp < HALF_PI + alpha) {
      float vi = (u_earthRadius * sin(tp)) / max(1e-6, cos(tp - alpha));
      if (vi < bestT) {
        bestT = vi;
        targetId = -2.0;
      }
    }
  }

  if (u_restrictionMode == 1 || u_restrictionMode == 3) {
    int kMax = min(u_neighborLimit, u_kSelected);
    for (int k = 0; k < 100; k += 1) {
      if (k >= kMax) break;
      int nb = texelFetch(u_knn, ivec2(k, c), 0).r;
      if (nb < 0 || nb == c) continue;
      vec3 nbN = texelFetch(u_cityMat, ivec2(0, nb), 0).xyz;
      vec3 nbE = texelFetch(u_cityMat, ivec2(1, nb), 0).xyz;
      vec3 nbO = texelFetch(u_cityMat, ivec2(3, nb), 0).xyz;

      vec3 r0 = texelFetch(u_rawRimAlpha, ivec2(0, nb), 0).xyz;
      float coneL = length(r0 - nbO);
      float l2 = coneL * coneL * 1.0001;
      vec3 w = mO - nbO;
      float wN = dot(w, nbN);
      float wE = dot(w, nbE);
      float dN = dot(d, nbN);
      float dE = dot(d, nbE);
      float a2 = dN * dN + dE * dE;
      float b2 = 2.0 * (wN * dN + wE * dE);
      float c2 = wN * wN + wE * wE - l2;

      float tEnter = 0.0;
      float tExit = coneL;
      if (a2 > 1e-12) {
        float disc = b2 * b2 - 4.0 * a2 * c2;
        if (disc < 0.0) continue;
        float sq = sqrt(disc);
        tEnter = max(0.0, (-b2 - sq) / (2.0 * a2));
        tExit = min(coneL, (-b2 + sq) / (2.0 * a2));
        if (tExit < tEnter) continue;
      }

      float aN = wN + tEnter * dN;
      float aE = wE + tEnter * dE;
      float bN = wN + tExit * dN;
      float bE = wE + tExit * dE;
      float nF = float(N);
      int fA = int(floor((norm2Pi(atan(aE, aN)) * nF) / TWO_PI)) % N;
      int fB = int(floor((norm2Pi(atan(bE, bN)) * nF) / TWO_PI)) % N;
      float cross2d = aN * bE - aE * bN;
      int startF = cross2d >= 0.0 ? (fA + N - 1) % N : (fB + N - 1) % N;
      int span = cross2d >= 0.0
        ? min(N, ((fB + N - fA) % N) + 3)
        : min(N, ((fA + N - fB) % N) + 3);

      for (int step = 0; step < 360; step += 1) {
        if (step >= span) break;
        int f = (startF + step) % N;
        vec4 rA = texelFetch(u_rawRimAlpha, ivec2(f, nb), 0);
        if (u_ignoreEngulfed != 0 && alpha + 1e-4 < rA.w) continue;
        int fNext = (f + 1) % N;
        vec3 r2 = texelFetch(u_rawRimAlpha, ivec2(fNext, nb), 0).xyz;
        float t = moller(mO, d, nbO, rA.xyz, r2);
        if (t < bestT) {
          bestT = t;
          targetId = float(nb);
        }
      }
    }
  }
  return vec2(bestT, targetId);
}

void main() {
  int r = int(gl_FragCoord.x);
  int c = int(gl_FragCoord.y);
  int N = u_azimuthCount;
  if (c >= u_cityCount || r >= N) {
    outColor = vec4(0.0);
    return;
  }

  if (u_pass == 0) {
    if (u_restrictionMode == 0) {
      outColor = vec4(0.0, -1.0, 0.0, 0.0);
      return;
    }
    vec3 mO = texelFetch(u_cityMat, ivec2(3, c), 0).xyz;
    vec4 rim = texelFetch(u_rawRimAlpha, ivec2(r, c), 0);
    float tRaw = max(1.0, length(rim.xyz - mO));
    float theta = (float(r) * TWO_PI) / float(N);
    vec2 w = evalRayWinner(c, theta, rim.w, tRaw);
    outColor = vec4(w.x, w.y, tRaw, 0.0);
    return;
  }

  if (u_restrictionMode == 0) {
    outColor = vec4(0.0);
    return;
  }
  int rNext = (r + 1) % N;
  vec4 w0 = texelFetch(u_winners, ivec2(r, c), 0);
  vec4 w1 = texelFetch(u_winners, ivec2(rNext, c), 0);
  int t0 = int(round(w0.y));
  int t1 = int(round(w1.y));
  bool isBorderStep = (t0 == -2 && t1 == -2 && abs(w0.x - w1.x) > u_earthRadius * 0.005);
  if (t0 == -1 || t1 == -1 || (t0 == t1 && !isBorderStep)) {
    outColor = vec4(0.0);
    return;
  }

  float lo = (float(r) * TWO_PI) / float(N);
  float hi = (float(r + 1) * TWO_PI) / float(N);
  vec4 rim0 = texelFetch(u_rawRimAlpha, ivec2(r, c), 0);
  vec4 rim1 = texelFetch(u_rawRimAlpha, ivec2(rNext, c), 0);
  float alphaMid = 0.5 * (rim0.w + rim1.w);
  float tRawMid = 0.5 * (w0.z + w1.z);

  float bestMidT = tRawMid;
  float bestMidTheta = 0.5 * (lo + hi);
  if (isBorderStep) {
    bestMidT = evalRayWinner(c, bestMidTheta, alphaMid, tRawMid).x;
  } else {
    for (int it = 0; it < 10; it += 1) {
      float mid = 0.5 * (lo + hi);
      vec2 res = evalRayWinner(c, mid, alphaMid, tRawMid);
      bestMidTheta = mid;
      bestMidT = res.x;
      if (int(round(res.y)) == t0) lo = mid;
      else hi = mid;
    }
  }

  vec3 mN = texelFetch(u_cityMat, ivec2(0, c), 0).xyz;
  vec3 mE = texelFetch(u_cityMat, ivec2(1, c), 0).xyz;
  vec3 mD = texelFetch(u_cityMat, ivec2(2, c), 0).xyz;
  vec3 mO = texelFetch(u_cityMat, ivec2(3, c), 0).xyz;
  float cosA = cos(alphaMid);
  float sinA = sin(alphaMid);
  vec3 d = mN * (cosA * cos(bestMidTheta)) + mE * (cosA * sin(bestMidTheta)) + mD * sinA;
  vec3 p = mO + d * bestMidT;
  outColor = vec4(p, 1.0);
}
