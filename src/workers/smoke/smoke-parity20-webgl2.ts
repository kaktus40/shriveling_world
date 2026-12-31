/**
 * @module src/workers/smoke/smoke-parity20-webgl2
 * WebGL2 10-year parity pass helper for the B1 20-city parity smoke test.
 */

import { compareConeIntersections } from "../../compute/benchmarks/cone-parity-bench.js";
import type { Parity20Dataset } from "../../compute/benchmarks/parity-20-campaign.js";
import { computeConeIntersectionsExhaustive } from "../../compute/generators/cone-intersections-exhaustive/generator.js";
import coneO7Frag from "../../compute/generators/cone-intersections-o7/shaders/webgl2.frag?raw";
import type { computeConeLengthAndKnnBase } from "../../compute/generators/cone-length-knn-base/generator.js";
import countryExtrusionFrag from "../../compute/generators/country-extrusion/shaders/webgl2.frag?raw";
import type { projectCountryVertices } from "../../compute/generators/country-projection/generator.js";
import countryProjectionFrag from "../../compute/generators/country-projection/shaders/webgl2.frag?raw";
import type { computeCurveBaseControls } from "../../compute/generators/curve-base-controls/generator.js";
import type { computeCurveHeightPrecompute } from "../../compute/generators/curve-height-precompute/generator.js";
import curveHeightFrag from "../../compute/generators/curve-height-precompute/shaders/webgl2.frag?raw";
import type { buildEdgeTransportAtlas } from "../../compute/generators/edge-transport-atlas/generator.js";
import { computeRawCones } from "../../compute/generators/raw-cones/generator.js";
import type { computeSpeedAlphaTable } from "../../compute/generators/speed-alpha-table/generator.js";
import { resolveSharedWebGl2Context } from "../../compute/gpuFramework/shared-gpu-runner.js";
import { EARTH_RADIUS_METERS } from "../../contracts/index.js";

export interface Parity20WebGl2Params {
  ds: Parity20Dataset;
  C: number;
  N: number;
  kMax: number;
  cityNedToEcef: Float64Array;
  matrices32: Float32Array;
  knnBase: ReturnType<typeof computeConeLengthAndKnnBase>;
  knnK: Int32Array;
  speedTable: ReturnType<typeof computeSpeedAlphaTable>;
  atlas: ReturnType<typeof buildEdgeTransportAtlas>;
  baseControls: ReturnType<typeof computeCurveBaseControls>;
  cpuHeights: ReturnType<typeof computeCurveHeightPrecompute>;
  cpuCountryProj: ReturnType<typeof projectCountryVertices>;
}

export interface Parity20WebGl2Result {
  webgl2ConeMismatches: number;
  webgl2ConeMaxErr: number;
  webgl2CurveMaxErr: number;
  webgl2CountryMaxErr: number;
  totalWebgl2Ms: number;
}

/**
 * Executes the WebGL2 10-year parity check across curve height, country
 * extrusion/projection, and Cone O7 intersection passes.
 */
export function runParity20WebGl2Pass(
  params: Parity20WebGl2Params,
): Parity20WebGl2Result {
  const {
    ds,
    C,
    N,
    kMax,
    cityNedToEcef,
    matrices32,
    knnBase,
    knnK,
    speedTable,
    atlas,
    baseControls,
    cpuHeights,
    cpuCountryProj,
  } = params;

  const tGl0 = performance.now();
  let webgl2ConeMismatches = 0;
  let webgl2ConeMaxErr = 0;
  let webgl2CurveMaxErr = 0;
  let webgl2CountryMaxErr = 0;

  const gl = resolveSharedWebGl2Context();
  if (!gl) throw new Error("WebGL2 unavailable");
  if (!gl.getExtension("EXT_color_buffer_float")) {
    throw new Error("EXT_color_buffer_float unavailable");
  }

  const vsSrc = `#version 300 es
    const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
    void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`;
  const compileProg = (fragSrc: string) => {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) throw new Error("WebGL2 alloc failed");
    gl.shaderSource(vs, vsSrc);
    gl.compileShader(vs);
    gl.shaderSource(fs, fragSrc);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(`WebGL2 frag error: ${gl.getShaderInfoLog(fs)}`);
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    return { prog, vs, fs };
  };
  const makeTex = (
    internalFmt: number,
    w: number,
    h: number,
    fmt: number,
    type: number,
    data: ArrayBufferView | null,
  ) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, fmt, type, data);
    return t;
  };

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

  // WebGL2 curve height precompute
  const edgeMetaF = new Float32Array(atlas.curveEdgeCount * 4);
  for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
    edgeMetaF[e * 4 + 0] = atlas.curveYearBegin[e];
    edgeMetaF[e * 4 + 1] = atlas.curveYearEnd[e];
    edgeMetaF[e * 4 + 2] = atlas.curveModeDenseIndexes[e];
    edgeMetaF[e * 4 + 3] = atlas.curveThetaRadians[e];
  }
  const glCtrlTex = makeTex(
    gl.RGBA32F,
    4,
    atlas.curveEdgeCount,
    gl.RGBA,
    gl.FLOAT,
    baseControls.curveBaseControls,
  );
  const glMetaTex = makeTex(
    gl.RGBA32F,
    1,
    atlas.curveEdgeCount,
    gl.RGBA,
    gl.FLOAT,
    edgeMetaF,
  );
  const glAgTex = makeTex(
    gl.RGBA32F,
    1,
    ds.yearCount,
    gl.RGBA,
    gl.FLOAT,
    speedTable.annualGlobals,
  );
  const glMsTex = makeTex(
    gl.R32F,
    speedTable.modeCount,
    ds.yearCount,
    gl.RED,
    gl.FLOAT,
    speedTable.modeSpeedMps,
  );
  const glHOut = makeTex(
    gl.RGBA32F,
    ds.yearCount,
    atlas.curveEdgeCount,
    gl.RGBA,
    gl.FLOAT,
    null,
  );
  const glHProg = compileProg(curveHeightFrag);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    glHOut,
    0,
  );
  gl.useProgram(glHProg.prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, glCtrlTex);
  gl.uniform1i(gl.getUniformLocation(glHProg.prog, "u_curveBaseControls"), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, glMetaTex);
  gl.uniform1i(gl.getUniformLocation(glHProg.prog, "u_curveEdgeMeta"), 1);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, glAgTex);
  gl.uniform1i(gl.getUniformLocation(glHProg.prog, "u_annualGlobals"), 2);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, glMsTex);
  gl.uniform1i(gl.getUniformLocation(glHProg.prog, "u_modeSpeedMps"), 3);
  gl.uniform1i(
    gl.getUniformLocation(glHProg.prog, "u_firstYear"),
    ds.firstYear,
  );
  gl.uniform1f(
    gl.getUniformLocation(glHProg.prog, "u_earthRadiusMeters"),
    EARTH_RADIUS_METERS,
  );
  gl.viewport(0, 0, ds.yearCount, atlas.curveEdgeCount);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const glHRgba = new Float32Array(ds.yearCount * atlas.curveEdgeCount * 4);
  gl.readPixels(
    0,
    0,
    ds.yearCount,
    atlas.curveEdgeCount,
    gl.RGBA,
    gl.FLOAT,
    glHRgba,
  );
  for (const y of ds.sampledYears) {
    const yi = y - ds.firstYear;
    for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
      const idx = e * ds.yearCount + yi;
      const diff = Math.abs(
        glHRgba[idx * 4] - cpuHeights.curveHeightByEdgeYear[idx],
      );
      if (diff > webgl2CurveMaxErr) webgl2CurveMaxErr = diff;
    }
  }
  gl.deleteTexture(glCtrlTex);
  gl.deleteTexture(glMetaTex);
  gl.deleteTexture(glAgTex);
  gl.deleteTexture(glMsTex);
  gl.deleteTexture(glHOut);
  gl.deleteProgram(glHProg.prog);
  gl.deleteShader(glHProg.vs);
  gl.deleteShader(glHProg.fs);

  // WebGL2 country extrusion + projection
  const cInTex = makeTex(
    gl.RGBA32F,
    C,
    1,
    gl.RGBA,
    gl.FLOAT,
    ds.countryInputVertices,
  );
  const cExtTex = makeTex(gl.RGBA32F, C, 1, gl.RGBA, gl.FLOAT, null);
  const cOutTex = makeTex(gl.RGBA32F, C, 1, gl.RGBA, gl.FLOAT, null);
  const glCExt = compileProg(countryExtrusionFrag);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    cExtTex,
    0,
  );
  gl.useProgram(glCExt.prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, cInTex);
  gl.uniform1i(gl.getUniformLocation(glCExt.prog, "u_countryInputVertices"), 0);
  gl.uniform1f(gl.getUniformLocation(glCExt.prog, "u_extrusion"), 25_000);
  gl.viewport(0, 0, C, 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  const glCProj = compileProg(countryProjectionFrag);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    cOutTex,
    0,
  );
  gl.useProgram(glCProj.prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, cExtTex);
  gl.uniform1i(
    gl.getUniformLocation(glCProj.prog, "u_countryExtrudedLonLat"),
    0,
  );
  gl.uniform1i(gl.getUniformLocation(glCProj.prog, "u_startMode"), 0);
  gl.uniform1i(gl.getUniformLocation(glCProj.prog, "u_endMode"), 1);
  gl.uniform1f(gl.getUniformLocation(glCProj.prog, "u_blendT"), 0.5);
  gl.uniform1f(
    gl.getUniformLocation(glCProj.prog, "u_earthRadius"),
    EARTH_RADIUS_METERS,
  );
  gl.viewport(0, 0, C, 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const glCOut = new Float32Array(C * 4);
  gl.readPixels(0, 0, C, 1, gl.RGBA, gl.FLOAT, glCOut);
  for (let c = 0; c < C; c += 1) {
    for (let k = 0; k < 3; k += 1) {
      const diff = Math.abs(
        glCOut[c * 4 + k] - cpuCountryProj.countryVertices[c * 3 + k],
      );
      if (diff > webgl2CountryMaxErr) webgl2CountryMaxErr = diff;
    }
  }
  gl.deleteTexture(cInTex);
  gl.deleteTexture(cExtTex);
  gl.deleteTexture(cOutTex);
  gl.deleteProgram(glCExt.prog);
  gl.deleteShader(glCExt.vs);
  gl.deleteShader(glCExt.fs);
  gl.deleteProgram(glCProj.prog);
  gl.deleteShader(glCProj.vs);
  gl.deleteShader(glCProj.fs);

  // WebGL2 Cone O7 across 10 sampled years
  const matTex = makeTex(gl.RGBA32F, 4, C, gl.RGBA, gl.FLOAT, matrices32);
  const knnTex = makeTex(gl.R32I, kMax, C, gl.RED_INTEGER, gl.INT, knnK);
  const rimTex = makeTex(gl.RGBA32F, N, C, gl.RGBA, gl.FLOAT, null);
  const o7OutTex = makeTex(gl.RGBA32F, N, C, gl.RGBA, gl.FLOAT, null);
  const glO7 = compileProg(coneO7Frag);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    o7OutTex,
    0,
  );
  gl.useProgram(glO7.prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, matTex);
  gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_cityMatrices"), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, rimTex);
  gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_rawConeRimEcef"), 1);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, knnTex);
  gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_knnSelectedBySector"), 2);
  gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_cityCount"), C);
  gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_azimuthCount"), N);
  gl.uniform1i(gl.getUniformLocation(glO7.prog, "u_neighborLimit"), kMax);

  const glTRgba = new Float32Array(C * N * 4);
  const glTOut = new Float32Array(C * N);
  for (const y of ds.sampledYears) {
    const raw = computeRawCones({
      cityCount: C,
      cityNedToEcef,
      annualGlobals: speedTable.annualGlobals,
      modeAlpha: speedTable.modeAlpha,
      modeCount: speedTable.modeCount,
      yearIndex: y - ds.firstYear,
      year: y,
      edgeRangesByCity: atlas.edgeRangesByCity,
      terrestrialModeDenseIndexes: atlas.terrestrialModeDenseIndexes,
      terrestrialYearBegin: atlas.terrestrialYearBegin,
      terrestrialYearEnd: atlas.terrestrialYearEnd,
      terrestrialAzimuthRadians: atlas.terrestrialAzimuthRadians,
      coneLengthMeters: knnBase.coneLengthMeters,
      attenuationRadians: Math.PI / 9,
      azimuthSampleCount: N,
    });
    const cpuExh = computeConeIntersectionsExhaustive({
      cityCount: C,
      cityNedToEcef: matrices32,
      rawConeRimEcef: raw.rawConeRimEcef,
      knnSelectedBySector: knnK,
      neighborLimit: kMax,
      kSelectedNeighbor: kMax,
      azimuthSampleCount: N,
    });
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, rimTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      N,
      C,
      gl.RGBA,
      gl.FLOAT,
      raw.rawConeRimEcef,
    );
    gl.viewport(0, 0, N, C);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, N, C, gl.RGBA, gl.FLOAT, glTRgba);
    for (let i = 0; i < C * N; i += 1) {
      glTOut[i] = glTRgba[i * 4];
    }
    const cmp = compareConeIntersections(cpuExh.tConesMeters, glTOut, 100.0);
    webgl2ConeMismatches += cmp.mismatches;
    if (cmp.maxErrorMeters > webgl2ConeMaxErr) {
      webgl2ConeMaxErr = cmp.maxErrorMeters;
    }
  }

  gl.deleteFramebuffer(fbo);
  gl.deleteTexture(matTex);
  gl.deleteTexture(knnTex);
  gl.deleteTexture(rimTex);
  gl.deleteTexture(o7OutTex);
  gl.deleteProgram(glO7.prog);
  gl.deleteShader(glO7.vs);
  gl.deleteShader(glO7.fs);

  const totalWebgl2Ms = performance.now() - tGl0;
  return {
    webgl2ConeMismatches,
    webgl2ConeMaxErr,
    webgl2CurveMaxErr,
    webgl2CountryMaxErr,
    totalWebgl2Ms,
  };
}
