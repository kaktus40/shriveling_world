#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_cityPos;
uniform sampler2D u_rawRimAlpha;
uniform sampler2D u_tCones;
uniform sampler2D u_tPays;
uniform int u_cityCount;
uniform int u_azimuthCount;
uniform int u_restrictionMode;
uniform float u_earthRadius;

layout(location = 0) out vec4 out_finalEcef;
layout(location = 1) out vec4 out_uv;

const float TWO_PI = 6.283185307179586;
const float PI = 3.141592653589793;
const float HALF_PI = 1.5707963267948966;
const float INF_F32 = 1e30;

float sampleTpays(int c, int r, int N) {
  float fIdx = (float(r) / float(N)) * 72.0;
  int i0 = int(floor(fIdx)) % 72;
  int i1 = (i0 + 1) % 72;
  float frac = fIdx - floor(fIdx);
  float v0 = texelFetch(u_tPays, ivec2(i0, c), 0).r;
  float v1 = texelFetch(u_tPays, ivec2(i1, c), 0).r;
  bool ok0 = v0 < 1e20;
  bool ok1 = v1 < 1e20;
  if (!ok0 && !ok1) return INF_F32;
  if (!ok0) return v1;
  if (!ok1) return v0;
  return v0 + (v1 - v0) * frac;
}

void main() {
  int r = int(gl_FragCoord.x);
  int c = int(gl_FragCoord.y);
  if (c >= u_cityCount || r >= u_azimuthCount) {
    out_finalEcef = vec4(0.0);
    out_uv = vec4(0.0);
    return;
  }

  vec3 s = texelFetch(u_cityPos, ivec2(0, c), 0).xyz;
  vec4 ra = texelFetch(u_rawRimAlpha, ivec2(r, c), 0);
  vec3 d = ra.xyz - s;
  float tRawLen = length(d);
  float tRaw = tRawLen > 0.0 ? tRawLen : 1.0;
  vec3 u = d / tRaw;
  float alpha = ra.w;

  float tPays = sampleTpays(c, r, u_azimuthCount);
  float vi = INF_F32;
  if (tPays < 1e20 && tPays < HALF_PI + alpha) {
    float denom = cos(tPays - alpha);
    if (abs(denom) > 1e-7) {
      vi = (u_earthRadius * sin(tPays)) / denom;
    }
  }

  float rawTCone = texelFetch(u_tCones, ivec2(r, c), 0).r;
  float tCone = (rawTCone >= 0.0 && rawTCone < 1e20) ? rawTCone : INF_F32;

  float tEff = tRaw;
  if (u_restrictionMode == 1) {
    tEff = min(tRaw, tCone);
  } else if (u_restrictionMode == 2) {
    tEff = min(tRaw, vi);
  } else if (u_restrictionMode == 3) {
    tEff = min(tRaw, min(tCone, vi));
  }

  vec3 fPos = s + u * tEff;
  out_finalEcef = vec4(fPos, 1.0);

  float fLen = max(1e-7, length(fPos));
  float lon = atan(fPos.y, fPos.x);
  float lat = asin(clamp(fPos.z / fLen, -1.0, 1.0));
  out_uv = vec4(0.5 + lon / TWO_PI, 0.5 - lat / PI, 0.0, 1.0);
}
