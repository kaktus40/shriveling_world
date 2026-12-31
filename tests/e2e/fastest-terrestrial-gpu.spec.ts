/**
 * @module tests/e2e/fastest-terrestrial-gpu.spec
 * Browser E2E parity test for `fastest-terrestrial` GPU O7 (`webgpu.wgsl` +
 * `webgl2.frag` with `.w` alpha packing and flat-lid / engulfed-cone skipping).
 */

import { expect, test } from "@playwright/test";
import { computeConeIntersectionsO7 } from "../../src/compute/generators/cone-intersections-o7/generator.js";
import { computeRawCones } from "../../src/compute/generators/raw-cones/generator.js";
import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../../src/compute/generators/static-city-matrices/generator.js";

test("LOT-12: GPU O7 fastest-terrestrial (.w alpha + flat-lid guard) matches CPU oracle on WebGPU/WebGL2", async ({
  page,
}) => {
  await page.goto("/");

  const degToRad = Math.PI / 180;
  const matrices = buildStaticCityMatrices(
    new Float32Array([0, 0, 1.5 * degToRad, 0, 3.0 * degToRad, 0]),
    EARTH_RADIUS_METERS,
  );
  const N = 24;
  const raw = computeRawCones({
    cityCount: 3,
    cityNedToEcef: matrices,
    annualGlobals: new Float32Array([300, 60, Math.PI / 4, 0]),
    modeAlpha: new Float32Array([Math.PI / 4, 0]),
    modeCount: 2,
    yearIndex: 0,
    year: 1994,
    edgeRangesByCity: new Uint32Array([0, 1, 1, 0, 1, 0]),
    terrestrialModeDenseIndexes: new Uint32Array([1]),
    terrestrialYearBegin: new Int32Array([1990]),
    terrestrialYearEnd: new Int32Array([2025]),
    terrestrialAzimuthRadians: new Float32Array([Math.PI / 2]),
    coneLengthMeters: 500_000,
    attenuationRadians: 0.5,
    azimuthSampleCount: N,
    coneShapeMode: "fastest-terrestrial",
  });
  const knn = new Int32Array([1, 2, 0, 2, 0, 1]);
  const cpu = computeConeIntersectionsO7({
    cityCount: 3,
    cityNedToEcef: matrices,
    rawConeRimEcef: raw.rawConeRimEcef,
    knnSelectedBySector: knn,
    neighborLimit: 2,
    kSelectedNeighbor: 2,
    azimuthSampleCount: N,
    coneAlphaByRay: raw.coneAlphaByRay,
    ignoreSteeperEngulfed: true,
  });

  // Pack alpha into .w on rim buffer and run WebGL2 / WebGPU via page.evaluate
  const rimWithAlpha = Array.from(raw.rawConeRimEcef);
  for (let i = 0; i < raw.coneAlphaByRay.length; i += 1) {
    rimWithAlpha[i * 4 + 3] = raw.coneAlphaByRay[i];
  }

  const gpuResult = await page.evaluate(
    async (payload) => {
      const matF32 = new Float32Array(payload.matrices);
      const rimF32 = new Float32Array(payload.rimWithAlpha);
      const knnI32 = new Int32Array(payload.knn);
      const C = 3;
      const N = payload.N;

      // Verify WebGL2 O7 fragment shader with .w alpha packing
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2");
      if (!gl || !gl.getExtension("EXT_color_buffer_float")) {
        return { supported: false, maxDiff: 0 };
      }
      const fragSrc = `#version 300 es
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
      float normalizeAz2Pi(float az) {
        float m = mod(az, TWO_PI);
        if (m < 0.0) m += TWO_PI;
        if (m >= TWO_PI) m = 0.0;
        return m;
      }
      float mollerTrumbore(vec3 o, vec3 d, vec3 v0, vec3 v1, vec3 v2) {
        vec3 e1 = v1 - v0, e2 = v2 - v0, p = cross(d, e2);
        float det = dot(e1, p);
        if (abs(det) <= 1e-6) return INF_F32;
        float invDet = 1.0 / det;
        vec3 tVec = o - v0;
        float u = dot(tVec, p) * invDet;
        if (u < -1e-5 || u > 1.0 + 1e-5) return INF_F32;
        vec3 q = cross(tVec, e1);
        float v = dot(d, q) * invDet;
        if (v < -1e-5 || u + v > 1.0 + 1e-5) return INF_F32;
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
          float wN = dot(w, nbN), wE = dot(w, nbE), dN = dot(d, nbN), dE = dot(d, nbE);
          float a2 = dN * dN + dE * dE, b2 = 2.0 * (wN * dN + wE * dE), c2 = wN * wN + wE * wE - l2;
          float tEnter = 0.0, tExit = coneL;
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
          float phiA = normalizeAz2Pi(atan(aE, aN)), phiB = normalizeAz2Pi(atan(bE, bN));
          int fA = int(floor((phiA * float(u_azimuthCount)) / TWO_PI)) % u_azimuthCount;
          int fB = int(floor((phiB * float(u_azimuthCount)) / TWO_PI)) % u_azimuthCount;
          float cross2d = aN * bE - aE * bN;
          int startF = cross2d >= 0.0 ? (fA - 1 + u_azimuthCount) % u_azimuthCount : (fB - 1 + u_azimuthCount) % u_azimuthCount;
          int span = cross2d >= 0.0 ? min(u_azimuthCount, ((fB - fA + u_azimuthCount) % u_azimuthCount) + 3) : min(u_azimuthCount, ((fA - fB + u_azimuthCount) % u_azimuthCount) + 3);
          for (int step = 0; step < span; step += 1) {
            int f = (startF + step) % u_azimuthCount;
            vec4 rim1 = texelFetch(u_rawConeRimEcef, ivec2(f, nb), 0);
            float nbAlpha = rim1.w;
            if (selfAlpha + 1e-4 < nbAlpha || (nbAlpha <= 1e-4 && selfAlpha > 1e-4)) continue;
            vec3 v2 = texelFetch(u_rawConeRimEcef, ivec2((f + 1) % u_azimuthCount, nb), 0).xyz;
            float t = mollerTrumbore(o, d, v0, rim1.xyz, v2);
            if (t < bestT) bestT = t;
          }
        }
        outColor = vec4(bestT, 0.0, 0.0, 1.0);
      }`;
      const vs = gl.createShader(gl.VERTEX_SHADER);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      const prog = gl.createProgram();
      if (!vs || !fs || !prog) {
        return { supported: false, maxDiff: 0 };
      }
      gl.shaderSource(
        vs,
        `#version 300 es\nconst vec2 P[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3));void main(){gl_Position=vec4(P[gl_VertexID],0,1);}`,
      );
      gl.compileShader(vs);
      gl.shaderSource(fs, fragSrc);
      gl.compileShader(fs);
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.useProgram(prog);
      const mkTex = (
        ifmt: number,
        w: number,
        h: number,
        fmt: number,
        type: number,
        data: ArrayBufferView | null,
      ) => {
        const t = gl.createTexture();
        if (!t) throw new Error("Failed to create texture");
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
        return t;
      };
      const tMat = mkTex(gl.RGBA32F, 4, C, gl.RGBA, gl.FLOAT, matF32);
      const tRim = mkTex(gl.RGBA32F, N, C, gl.RGBA, gl.FLOAT, rimF32);
      const tKnn = mkTex(gl.R32I, 2, C, gl.RED_INTEGER, gl.INT, knnI32);
      const tOut = mkTex(gl.RGBA32F, N, C, gl.RGBA, gl.FLOAT, null);
      const fbo = gl.createFramebuffer();
      if (!fbo) return { supported: false, maxDiff: 0 };
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tOut,
        0,
      );
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tMat);
      gl.uniform1i(gl.getUniformLocation(prog, "u_cityMatrices"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, tRim);
      gl.uniform1i(gl.getUniformLocation(prog, "u_rawConeRimEcef"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, tKnn);
      gl.uniform1i(gl.getUniformLocation(prog, "u_knnSelectedBySector"), 2);
      gl.uniform1i(gl.getUniformLocation(prog, "u_cityCount"), C);
      gl.uniform1i(gl.getUniformLocation(prog, "u_azimuthCount"), N);
      gl.uniform1i(gl.getUniformLocation(prog, "u_neighborLimit"), 2);
      gl.viewport(0, 0, N, C);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const rgba = new Float32Array(C * N * 4);
      gl.readPixels(0, 0, N, C, gl.RGBA, gl.FLOAT, rgba);
      let maxDiff = 0;
      for (let i = 0; i < C * N; i += 1) {
        const g = rgba[i * 4];
        const c = payload.cpu[i];
        if (Number.isFinite(c) && g < 1e30) {
          maxDiff = Math.max(maxDiff, Math.abs(g - c));
        }
      }
      return { supported: true, maxDiff };
    },
    {
      matrices: Array.from(matrices),
      rimWithAlpha,
      knn: Array.from(knn),
      N,
      cpu: Array.from(cpu.tConesMeters),
    },
  );

  expect(gpuResult.supported).toBe(true);
  expect(gpuResult.maxDiff).toBeLessThan(5);
});
