#version 300 es
precision highp float;
precision highp isampler2D;

// 5-point Gauss-Legendre + 50-iter secant curve height solver (REQ-GEN-019).
// Pixel (yearIndex yi, edgeIndex e) outputs h in outColor.r.
uniform sampler2D u_curveBaseControls;
uniform sampler2D u_curveEdgeMeta;     // vec4(yearBegin, yearEnd, modeDenseIndex, thetaRadians)
uniform sampler2D u_annualGlobals;     // vec4(Vmax, Vroad, roadAlpha, 0) at (yi, 0)
uniform sampler2D u_modeSpeedMps;      // texel (modeDenseIndex, yi).r
uniform int u_firstYear;
uniform float u_earthRadiusMeters;

out vec4 outColor;

float bezierArcLengthGL5(vec3 a, vec3 p, vec3 q, vec3 b) {
  float nodes[5] = float[5](
    0.046910077030668,
    0.2307653449471585,
    0.5,
    0.7692346550528415,
    0.953089922969332
  );
  float weights[5] = float[5](
    0.1184634425280945,
    0.2393143352496832,
    0.2844444444444444,
    0.2393143352496832,
    0.1184634425280945
  );
  float sum = 0.0;
  for (int i = 0; i < 5; i += 1) {
    float t = nodes[i];
    float omt = 1.0 - t;
    float c0 = 3.0 * omt * omt;
    float c1 = 6.0 * omt * t;
    float c2 = 3.0 * t * t;
    vec3 deriv = c0 * (p - a) + c1 * (q - p) + c2 * (b - q);
    sum += weights[i] * length(deriv);
  }
  return sum;
}

void main() {
  int yi = int(gl_FragCoord.x);
  int e = int(gl_FragCoord.y);
  int year = u_firstYear + yi;

  vec4 meta = texelFetch(u_curveEdgeMeta, ivec2(e, 0), 0);
  int yBegin = int(round(meta.x));
  int yEnd = int(round(meta.y));
  int mIdx = int(round(meta.z));
  float theta = meta.w;

  if (year < yBegin || year > yEnd) {
    outColor = vec4(-1.0, 0.0, 0.0, 1.0);
    return;
  }

  float vMode = texelFetch(u_modeSpeedMps, ivec2(mIdx, yi), 0).r;
  if (vMode < 0.0) {
    outColor = vec4(-1.0, 0.0, 0.0, 1.0);
    return;
  }

  float R = u_earthRadiusMeters;
  float dMeters = theta * R;
  float dKm = dMeters * 0.001;
  float vMax = texelFetch(u_annualGlobals, ivec2(yi, 0), 0).x;
  float vModel = dKm >= 2000.0 ? vMode : vMode * max(1e-3, dKm / 2000.0);
  float speedRatio = (vMax * theta) / max(1e-6, 2.0 * vModel);

  if (speedRatio <= 1.0) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec3 a = texelFetch(u_curveBaseControls, ivec2(0, e), 0).xyz * R;
  vec3 b = texelFetch(u_curveBaseControls, ivec2(1, e), 0).xyz * R;
  vec3 p0 = texelFetch(u_curveBaseControls, ivec2(2, e), 0).xyz;
  vec3 q0 = texelFetch(u_curveBaseControls, ivec2(3, e), 0).xyz;
  float lTarget = dMeters * speedRatio;

  float h0 = 0.0;
  float f0 = bezierArcLengthGL5(a, p0 * R, q0 * R, b) - lTarget;
  if (abs(f0) <= 10.0) {
    outColor = vec4(h0, 0.0, 0.0, 1.0);
    return;
  }

  float h1 = dMeters * max(1.0, speedRatio - 1.0) * 0.5;
  float rh1 = R + h1;
  float f1 = bezierArcLengthGL5(a, p0 * rh1, q0 * rh1, b) - lTarget;

  for (int iter = 0; iter < 50; iter += 1) {
    if (abs(f1) <= 10.0 || abs(f1 - f0) <= 1e-5) {
      break;
    }
    float h2 = max(0.0, h1 - (f1 * (h1 - h0)) / (f1 - f0));
    h0 = h1;
    f0 = f1;
    h1 = h2;
    float rh2 = R + h1;
    f1 = bezierArcLengthGL5(a, p0 * rh2, q0 * rh2, b) - lTarget;
  }

  outColor = vec4(h1, 0.0, 0.0, 1.0);
}
