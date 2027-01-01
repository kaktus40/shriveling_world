/**
 * @module src/compute/generators/cone-seam-stitch/gpu-runner
 * GPU-first executor for `cone-seam-stitch` (`REQ-GEN-026`) supporting
 * WebGPU compute (`shaders/webgpu.wgsl`) and WebGL2 GPGPU (`shaders/webgl2.frag`),
 * sharing `gpuFramework`'s `GPUDevice` / `WebGL2RenderingContext`, with CPU fallback.
 */

import type {
  ComputeProfile,
  ConeRestrictionMode,
  GpuFrameworkService,
} from "../../../contracts/index.js";
import {
  ensureWebGpuBuffer,
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../gpuFramework/shared-gpu-runner.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";
import {
  type ConeSeamStitchInput,
  type ConeSeamStitchResult,
  computeConeSeamStitch,
} from "./generator.js";
import seamWebgl2Frag from "./shaders/webgl2.frag?raw";
import seamWebgpuWgsl from "./shaders/webgpu.wgsl?raw";

const TWO_PI = Math.PI * 2;
const BUF = typeof GPUBufferUsage !== "undefined" ? GPUBufferUsage : null;
const USAGE_UNIFORM_DST = BUF ? BUF.UNIFORM | BUF.COPY_DST : 0x48;
const USAGE_STORAGE_DST = BUF ? BUF.STORAGE | BUF.COPY_DST : 0x88;
const USAGE_STORAGE_SRC = BUF ? BUF.STORAGE | BUF.COPY_SRC : 0x84;
const USAGE_READBACK = BUF ? BUF.COPY_DST | BUF.MAP_READ : 0x09;
const MAP_READ = typeof GPUMapMode !== "undefined" ? GPUMapMode.READ : 1;

export interface GpuSeamStitchRunner {
  run(
    profile: ComputeProfile,
    input: ConeSeamStitchInput,
  ): Promise<ConeSeamStitchResult>;
  dispose(): void;
}

function restrictionCode(mode: ConeRestrictionMode): number {
  if (mode === "raw") return 0;
  if (mode === "cones-only") return 1;
  if (mode === "countries-only") return 2;
  return 3;
}

function assembleStitchedMesh(
  input: ConeSeamStitchInput,
  seamWedges: Float32Array,
): ConeSeamStitchResult {
  const N = input.azimuthSampleCount;
  const C = input.cityCount;
  const vertsPerCity = N + 1;
  const baseVertCount = C * vertsPerCity;

  const posList: number[] = [];
  const uvList: number[] = [];
  const modeList: number[] = [];

  for (let c = 0; c < C; c += 1) {
    const sx = input.cityNedToEcef[c * 16 + 12];
    const sy = input.cityNedToEcef[c * 16 + 13];
    const sz = input.cityNedToEcef[c * 16 + 14];
    const sLen = Math.hypot(sx, sy, sz) || 1;
    posList.push(sx, sy, sz);
    uvList.push(
      0.5 + Math.atan2(sy, sx) / TWO_PI,
      0.5 - Math.asin(Math.max(-1, Math.min(1, sz / sLen))) / Math.PI,
    );
    modeList.push(255);

    for (let r = 0; r < N; r += 1) {
      const rayIdx = c * N + r;
      posList.push(
        input.coneFinalEcef[rayIdx * 4 + 0],
        input.coneFinalEcef[rayIdx * 4 + 1],
        input.coneFinalEcef[rayIdx * 4 + 2],
      );
      uvList.push(input.coneUvs[rayIdx * 2 + 0], input.coneUvs[rayIdx * 2 + 1]);
      modeList.push(input.coneModeIndexByRay[rayIdx] ?? 255);
    }
  }

  const indices: number[] = [];
  for (let c = 0; c < C; c += 1) {
    const baseV = c * vertsPerCity;
    for (let r = 0; r < N; r += 1) {
      const rNext = (r + 1) % N;
      const vApex = baseV;
      const v0 = baseV + 1 + r;
      const v1 = baseV + 1 + rNext;
      const wIdx = (c * N + r) * 4;
      if (seamWedges[wIdx + 3] <= 0.5) {
        indices.push(vApex, v0, v1);
        continue;
      }
      const px = seamWedges[wIdx + 0];
      const py = seamWedges[wIdx + 1];
      const pz = seamWedges[wIdx + 2];
      const pLen = Math.hypot(px, py, pz) || 1;
      const seamIdx = posList.length / 3;
      posList.push(px, py, pz);
      uvList.push(
        0.5 + Math.atan2(py, px) / TWO_PI,
        0.5 - Math.asin(Math.max(-1, Math.min(1, pz / pLen))) / Math.PI,
      );
      modeList.push(input.coneModeIndexByRay[c * N + r] ?? 255);
      indices.push(vApex, v0, seamIdx, vApex, seamIdx, v1);
    }
  }

  return {
    vertexCount: Math.max(baseVertCount, posList.length / 3),
    positionsEcef: new Float32Array(posList),
    uvs: new Float32Array(uvList),
    modeIndexByVertex: new Uint8Array(modeList),
    indexBuffer: new Uint32Array(indices),
  };
}

/** Creates a reusable GPU runner for `cone-seam-stitch`. */
export function createGpuSeamStitchRunner(
  gpuFramework?: GpuFrameworkService,
): GpuSeamStitchRunner {
  let gpuDevice: GPUDevice | null = null;
  let pipe1: GPUComputePipeline | null = null;
  let pipe2: GPUComputePipeline | null = null;
  const bufs: {
    params: GPUBuffer | null;
    city: GPUBuffer | null;
    rim: GPUBuffer | null;
    knn: GPUBuffer | null;
    tpays: GPUBuffer | null;
    winners: GPUBuffer | null;
    seams: GPUBuffer | null;
    readback: GPUBuffer | null;
    caps: Record<string, number>;
    bg1: GPUBindGroup | null;
    bg2: GPUBindGroup | null;
  } = {
    params: null,
    city: null,
    rim: null,
    knn: null,
    tpays: null,
    winners: null,
    seams: null,
    readback: null,
    caps: {},
    bg1: null,
    bg2: null,
  };

  let glProg: WebGLProgram | null = null;

  async function runWebGpu(
    input: ConeSeamStitchInput,
  ): Promise<Float32Array | null> {
    const dev = await resolveSharedWebGpuDevice(gpuFramework);
    if (!dev) return null;
    if (gpuDevice !== dev) {
      gpuDevice = dev;
      const mod = dev.createShaderModule({ code: seamWebgpuWgsl });
      pipe1 = dev.createComputePipeline({
        layout: "auto",
        compute: { module: mod, entryPoint: "pass1_winners" },
      });
      pipe2 = dev.createComputePipeline({
        layout: "auto",
        compute: { module: mod, entryPoint: "pass2_seams" },
      });
      bufs.bg1 = null;
      bufs.bg2 = null;
    }
    if (!pipe1 || !pipe2) return null;

    const C = input.cityCount;
    const N = input.azimuthSampleCount;
    const totalRays = C * N;
    const cityF32 = new Float32Array(input.cityNedToEcef);
    const rimAlpha = new Float32Array(totalRays * 4);
    for (let i = 0; i < totalRays; i += 1) {
      rimAlpha[i * 4 + 0] = input.rawConeRimEcef[i * 4 + 0];
      rimAlpha[i * 4 + 1] = input.rawConeRimEcef[i * 4 + 1];
      rimAlpha[i * 4 + 2] = input.rawConeRimEcef[i * 4 + 2];
      rimAlpha[i * 4 + 3] = input.coneAlphaByRay[i];
    }
    const knnData =
      input.knnSelectedBySector.length > 0
        ? input.knnSelectedBySector
        : new Int32Array([-1]);
    const tpaysData = new Float32Array(C * 360);
    for (let i = 0; i < tpaysData.length; i += 1) {
      const v = input.tPaysRadians[i];
      tpaysData[i] = Number.isFinite(v) ? v : 1e30;
    }

    const pArr = new ArrayBuffer(32);
    const u32 = new Uint32Array(pArr);
    const f32 = new Float32Array(pArr);
    u32[0] = C;
    u32[1] = N;
    u32[2] = input.neighborLimit;
    u32[3] = input.kSelectedNeighbor;
    u32[4] = restrictionCode(input.coneRestrictionMode);
    u32[5] = input.ignoreSteeperEngulfed ? 1 : 0;
    f32[6] = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;

    let recreated = false;
    const alloc = (
      key:
        | "params"
        | "city"
        | "rim"
        | "knn"
        | "tpays"
        | "winners"
        | "seams"
        | "readback",
      bytes: number,
      usage: number,
    ) => {
      const r = ensureWebGpuBuffer(
        dev,
        bufs[key],
        bufs.caps[key] ?? 0,
        bytes,
        usage,
      );
      if (r.resized) recreated = true;
      bufs[key] = r.buffer;
      bufs.caps[key] = r.capacity;
      return r.buffer;
    };

    const pBuf = alloc("params", 32, USAGE_UNIFORM_DST);
    const cBuf = alloc("city", cityF32.byteLength, USAGE_STORAGE_DST);
    const rBuf = alloc("rim", rimAlpha.byteLength, USAGE_STORAGE_DST);
    const kBuf = alloc("knn", knnData.byteLength, USAGE_STORAGE_DST);
    const tBuf = alloc("tpays", tpaysData.byteLength, USAGE_STORAGE_DST);
    const wBuf = alloc("winners", totalRays * 16, USAGE_STORAGE_SRC);
    const sBuf = alloc("seams", totalRays * 16, USAGE_STORAGE_SRC);
    const rbBuf = alloc("readback", totalRays * 16, USAGE_READBACK);

    dev.queue.writeBuffer(pBuf, 0, pArr);
    dev.queue.writeBuffer(cBuf, 0, cityF32);
    dev.queue.writeBuffer(rBuf, 0, rimAlpha);
    dev.queue.writeBuffer(kBuf, 0, knnData);
    dev.queue.writeBuffer(tBuf, 0, tpaysData);

    if (recreated || !bufs.bg1 || !bufs.bg2) {
      const entries = [
        { binding: 0, resource: { buffer: pBuf } },
        { binding: 1, resource: { buffer: cBuf } },
        { binding: 2, resource: { buffer: rBuf } },
        { binding: 3, resource: { buffer: kBuf } },
        { binding: 4, resource: { buffer: tBuf } },
        { binding: 5, resource: { buffer: wBuf } },
        { binding: 6, resource: { buffer: sBuf } },
      ];
      bufs.bg1 = dev.createBindGroup({
        layout: pipe1.getBindGroupLayout(0),
        entries,
      });
      bufs.bg2 = dev.createBindGroup({
        layout: pipe2.getBindGroupLayout(0),
        entries,
      });
    }

    const wg = Math.max(1, Math.ceil(totalRays / 64));
    const enc = dev.createCommandEncoder();
    const p1 = enc.beginComputePass();
    p1.setPipeline(pipe1);
    p1.setBindGroup(0, bufs.bg1);
    p1.dispatchWorkgroups(wg);
    p1.end();

    const p2 = enc.beginComputePass();
    p2.setPipeline(pipe2);
    p2.setBindGroup(0, bufs.bg2);
    p2.dispatchWorkgroups(wg);
    p2.end();

    enc.copyBufferToBuffer(sBuf, 0, rbBuf, 0, totalRays * 16);
    dev.queue.submit([enc.finish()]);

    await rbBuf.mapAsync(MAP_READ, 0, totalRays * 16);
    const out = new Float32Array(
      rbBuf.getMappedRange(0, totalRays * 16).slice(0),
    );
    rbBuf.unmap();
    return out;
  }

  function runWebGl2(input: ConeSeamStitchInput): Float32Array | null {
    const g = resolveSharedWebGl2Context(gpuFramework);
    if (!g) return null;
    if (!g.getExtension("EXT_color_buffer_float")) return null;

    if (!glProg) {
      const vs = g.createShader(g.VERTEX_SHADER);
      const fs = g.createShader(g.FRAGMENT_SHADER);
      const prog = g.createProgram();
      if (!vs || !fs || !prog) return null;
      g.shaderSource(
        vs,
        `#version 300 es
        const vec2 P[4]=vec2[4](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(1,1));
        void main(){ gl_Position=vec4(P[gl_VertexID],0.0,1.0); }`,
      );
      g.compileShader(vs);
      g.shaderSource(fs, seamWebgl2Frag);
      g.compileShader(fs);
      g.attachShader(prog, vs);
      g.attachShader(prog, fs);
      g.linkProgram(prog);
      g.deleteShader(vs);
      g.deleteShader(fs);
      if (!g.getProgramParameter(prog, g.LINK_STATUS)) {
        g.deleteProgram(prog);
        return null;
      }
      glProg = prog;
    }

    const C = input.cityCount;
    const N = input.azimuthSampleCount;
    const cityF32 = new Float32Array(input.cityNedToEcef);
    const rimAlpha = new Float32Array(C * N * 4);
    for (let i = 0; i < C * N; i += 1) {
      rimAlpha[i * 4 + 0] = input.rawConeRimEcef[i * 4 + 0];
      rimAlpha[i * 4 + 1] = input.rawConeRimEcef[i * 4 + 1];
      rimAlpha[i * 4 + 2] = input.rawConeRimEcef[i * 4 + 2];
      rimAlpha[i * 4 + 3] = input.coneAlphaByRay[i];
    }
    const knnW = Math.max(1, input.neighborLimit);
    const knnData = new Int32Array(C * knnW).fill(-1);
    for (
      let i = 0;
      i < Math.min(knnData.length, input.knnSelectedBySector.length);
      i += 1
    ) {
      knnData[i] = input.knnSelectedBySector[i];
    }
    const tpaysData = new Float32Array(C * 360);
    for (let i = 0; i < tpaysData.length; i += 1) {
      const v = input.tPaysRadians[i];
      tpaysData[i] = Number.isFinite(v) ? v : 1e30;
    }

    const mkTex = (
      intFmt: number,
      w: number,
      h: number,
      fmt: number,
      type: number,
      data: ArrayBufferView | null,
    ) => {
      const tex = g.createTexture();
      g.bindTexture(g.TEXTURE_2D, tex);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      g.texImage2D(g.TEXTURE_2D, 0, intFmt, w, h, 0, fmt, type, data);
      return tex;
    };

    const tCity = mkTex(g.RGBA32F, 4, C, g.RGBA, g.FLOAT, cityF32);
    const tRim = mkTex(g.RGBA32F, N, C, g.RGBA, g.FLOAT, rimAlpha);
    const tKnn = mkTex(g.R32I, knnW, C, g.RED_INTEGER, g.INT, knnData);
    const tPays = mkTex(g.RGBA32F, 90, C, g.RGBA, g.FLOAT, tpaysData);
    const tWin = mkTex(g.RGBA32F, N, C, g.RGBA, g.FLOAT, null);
    const tSeams = mkTex(g.RGBA32F, N, C, g.RGBA, g.FLOAT, null);

    const fbo = g.createFramebuffer();
    g.bindFramebuffer(g.FRAMEBUFFER, fbo);
    g.useProgram(glProg);
    g.viewport(0, 0, N, C);

    const activeProg = glProg;
    const bindTex = (unit: number, name: string, tex: WebGLTexture | null) => {
      g.activeTexture(g.TEXTURE0 + unit);
      g.bindTexture(g.TEXTURE_2D, tex);
      g.uniform1i(g.getUniformLocation(activeProg, name), unit);
    };
    bindTex(0, "u_cityMat", tCity);
    bindTex(1, "u_rawRimAlpha", tRim);
    bindTex(2, "u_knn", tKnn);
    bindTex(3, "u_tPays", tPays);
    g.uniform1i(g.getUniformLocation(glProg, "u_cityCount"), C);
    g.uniform1i(g.getUniformLocation(glProg, "u_azimuthCount"), N);
    g.uniform1i(
      g.getUniformLocation(glProg, "u_neighborLimit"),
      input.neighborLimit,
    );
    g.uniform1i(
      g.getUniformLocation(glProg, "u_kSelected"),
      input.kSelectedNeighbor,
    );
    g.uniform1i(
      g.getUniformLocation(glProg, "u_restrictionMode"),
      restrictionCode(input.coneRestrictionMode),
    );
    g.uniform1i(
      g.getUniformLocation(glProg, "u_ignoreEngulfed"),
      input.ignoreSteeperEngulfed ? 1 : 0,
    );
    g.uniform1f(
      g.getUniformLocation(glProg, "u_earthRadius"),
      input.earthRadiusMeters ?? EARTH_RADIUS_METERS,
    );

    g.framebufferTexture2D(
      g.FRAMEBUFFER,
      g.COLOR_ATTACHMENT0,
      g.TEXTURE_2D,
      tWin,
      0,
    );
    g.uniform1i(g.getUniformLocation(glProg, "u_pass"), 0);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);

    g.framebufferTexture2D(
      g.FRAMEBUFFER,
      g.COLOR_ATTACHMENT0,
      g.TEXTURE_2D,
      tSeams,
      0,
    );
    bindTex(4, "u_winners", tWin);
    g.uniform1i(g.getUniformLocation(glProg, "u_pass"), 1);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);

    const out = new Float32Array(C * N * 4);
    g.readPixels(0, 0, N, C, g.RGBA, g.FLOAT, out);

    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.deleteFramebuffer(fbo);
    for (const t of [tCity, tRim, tKnn, tPays, tWin, tSeams]) {
      g.deleteTexture(t);
    }
    return out;
  }

  return {
    async run(profile, input) {
      if (
        input.cityCount === 0 ||
        input.azimuthSampleCount === 0 ||
        input.coneRestrictionMode === "raw" ||
        input.coneHitTargetIds
      ) {
        return computeConeSeamStitch(input);
      }

      if (profile === "webgpu") {
        const wgOut = await runWebGpu(input);
        if (wgOut) return assembleStitchedMesh(input, wgOut);
      }
      if (profile === "webgl2" || profile === "webgpu") {
        const glOut = runWebGl2(input);
        if (glOut) return assembleStitchedMesh(input, glOut);
      }
      return computeConeSeamStitch(input);
    },

    dispose() {
      for (const key of [
        "params",
        "city",
        "rim",
        "knn",
        "tpays",
        "winners",
        "seams",
        "readback",
      ] as const) {
        bufs[key]?.destroy();
        bufs[key] = null;
      }
      bufs.bg1 = null;
      bufs.bg2 = null;
      bufs.caps = {};
      gpuDevice = null;
      pipe1 = null;
      pipe2 = null;
      const g = resolveSharedWebGl2Context(gpuFramework);
      if (g && glProg) g.deleteProgram(glProg);
      glProg = null;
    },
  };
}
