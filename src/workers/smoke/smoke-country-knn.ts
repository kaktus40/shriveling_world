/**
 * @module src/workers/smoke/smoke-country-knn
 * Browser smoke hooks for country extrusion/projection and cone-length-knn-base shaders.
 */

import { computeConeLengthAndKnnBase } from "../../compute/generators/cone-length-knn-base/generator.js";
import knnBaseWebGl2Frag from "../../compute/generators/cone-length-knn-base/shaders/webgl2.frag?raw";
import knnBaseWebGpuWgsl from "../../compute/generators/cone-length-knn-base/shaders/webgpu.wgsl?raw";
import { computeCountryExtrusion } from "../../compute/generators/country-extrusion/generator.js";
import countryExtrusionFrag from "../../compute/generators/country-extrusion/shaders/webgl2.frag?raw";
import countryExtrusionWgsl from "../../compute/generators/country-extrusion/shaders/webgpu.wgsl?raw";
import { projectCountryVertices } from "../../compute/generators/country-projection/generator.js";
import countryProjectionFrag from "../../compute/generators/country-projection/shaders/webgl2.frag?raw";
import countryProjectionWgsl from "../../compute/generators/country-projection/shaders/webgpu.wgsl?raw";
import { buildStaticCityMatrices } from "../../compute/generators/static-city-matrices/generator.js";
import {
  resolveSharedWebGl2Context,
  resolveSharedWebGpuDevice,
} from "../../compute/gpuFramework/shared-gpu-runner.js";
import { createWebGpuFramework } from "../../compute/gpuFramework/webgpu/index.js";
import {
  EARTH_RADIUS_METERS,
  type GeneratorManifest,
} from "../../contracts/index.js";

export function installCountryAndKnnSmoke(): void {
  (
    window as unknown as {
      __swCountryShadersSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuExtrudedTopH: number;
        gpuExtrudedTopH: number;
        webgl2ExtrudedTopH: number;
        cpuProjected: [number, number, number];
        gpuProjected: [number, number, number];
        webgl2Projected: [number, number, number];
      }>;
    }
  ).__swCountryShadersSmoke = async () => {
    const countryInputVertices = new Float32Array([
      0.25, 0.5, 0.0, 1.0, 0.25, 0.5, 0.0, 0.0,
    ]);
    const extrusion = 45_000;
    const cpuExt = computeCountryExtrusion({
      vertexCount: 2,
      countryInputVertices,
      extrusion,
    });
    const cpuProj = projectCountryVertices({
      vertexCount: 2,
      countryExtrudedLonLat: cpuExt.countryExtrudedLonLat,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });

    let webgpuSupported = false;
    let gpuExtrudedTopH = 0;
    let gpuProjected: [number, number, number] = [0, 0, 0];

    if ("gpu" in navigator) {
      const device = await resolveSharedWebGpuDevice();
      if (device) {
        webgpuSupported = true;

        const inBuf = device.createBuffer({
          size: countryInputVertices.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(inBuf, 0, countryInputVertices);

        const extBuf = device.createBuffer({
          size: countryInputVertices.byteLength,
          usage:
            GPUBufferUsage.STORAGE |
            GPUBufferUsage.COPY_SRC |
            GPUBufferUsage.COPY_DST,
        });
        const extParams = new ArrayBuffer(16);
        new Uint32Array(extParams, 0, 1)[0] = 2;
        new Float32Array(extParams, 4, 1)[0] = extrusion;
        const extParamsBuf = device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(extParamsBuf, 0, extParams);

        const extMod = device.createShaderModule({
          code: countryExtrusionWgsl,
        });
        const extPipe = device.createComputePipeline({
          layout: "auto",
          compute: { module: extMod, entryPoint: "main" },
        });
        const extBg = device.createBindGroup({
          layout: extPipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: inBuf } },
            { binding: 1, resource: { buffer: extBuf } },
            { binding: 2, resource: { buffer: extParamsBuf } },
          ],
        });

        const outBuf = device.createBuffer({
          size: 2 * 3 * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const projParams = new ArrayBuffer(32);
        new Uint32Array(projParams, 0, 3).set([2, 0, 1]);
        new Float32Array(projParams, 12, 2).set([0.5, EARTH_RADIUS_METERS]);
        const projParamsBuf = device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(projParamsBuf, 0, projParams);

        const projMod = device.createShaderModule({
          code: countryProjectionWgsl,
        });
        const projPipe = device.createComputePipeline({
          layout: "auto",
          compute: { module: projMod, entryPoint: "main" },
        });
        const projBg = device.createBindGroup({
          layout: projPipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: extBuf } },
            { binding: 1, resource: { buffer: outBuf } },
            { binding: 2, resource: { buffer: projParamsBuf } },
          ],
        });

        const extRead = device.createBuffer({
          size: countryInputVertices.byteLength,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const outRead = device.createBuffer({
          size: 2 * 3 * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });

        const enc = device.createCommandEncoder();
        const p1 = enc.beginComputePass();
        p1.setPipeline(extPipe);
        p1.setBindGroup(0, extBg);
        p1.dispatchWorkgroups(1);
        p1.end();

        const p2 = enc.beginComputePass();
        p2.setPipeline(projPipe);
        p2.setBindGroup(0, projBg);
        p2.dispatchWorkgroups(1);
        p2.end();

        enc.copyBufferToBuffer(extBuf, 0, extRead, 0, extBuf.size);
        enc.copyBufferToBuffer(outBuf, 0, outRead, 0, outBuf.size);
        device.queue.submit([enc.finish()]);

        await extRead.mapAsync(GPUMapMode.READ);
        const extOut = new Float32Array(extRead.getMappedRange().slice(0));
        extRead.unmap();
        gpuExtrudedTopH = extOut[2];

        await outRead.mapAsync(GPUMapMode.READ);
        const projOut = new Float32Array(outRead.getMappedRange().slice(0));
        outRead.unmap();
        gpuProjected = [projOut[0], projOut[1], projOut[2]];

        inBuf.destroy();
        extBuf.destroy();
        extParamsBuf.destroy();
        outBuf.destroy();
        projParamsBuf.destroy();
        extRead.destroy();
        outRead.destroy();
      }
    }

    const gl = resolveSharedWebGl2Context();
    if (!gl) throw new Error("WebGL2 context unavailable");
    if (!gl.getExtension("EXT_color_buffer_float")) {
      throw new Error("EXT_color_buffer_float unavailable");
    }

    const makeTex = (data: Float32Array | null) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        2,
        1,
        0,
        gl.RGBA,
        gl.FLOAT,
        data,
      );
      return tex;
    };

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

    const inTex = makeTex(countryInputVertices);
    const extTex = makeTex(null);
    const outTex = makeTex(null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    const extProg = compileProg(countryExtrusionFrag);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      extTex,
      0,
    );
    gl.useProgram(extProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, inTex);
    gl.uniform1i(
      gl.getUniformLocation(extProg.prog, "u_countryInputVertices"),
      0,
    );
    gl.uniform1f(gl.getUniformLocation(extProg.prog, "u_extrusion"), extrusion);
    gl.viewport(0, 0, 2, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const extRgba = new Float32Array(2 * 4);
    gl.readPixels(0, 0, 2, 1, gl.RGBA, gl.FLOAT, extRgba);
    const webgl2ExtrudedTopH = extRgba[2];

    const projProg = compileProg(countryProjectionFrag);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      outTex,
      0,
    );
    gl.useProgram(projProg.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, extTex);
    gl.uniform1i(
      gl.getUniformLocation(projProg.prog, "u_countryExtrudedLonLat"),
      0,
    );
    gl.uniform1i(gl.getUniformLocation(projProg.prog, "u_startMode"), 0);
    gl.uniform1i(gl.getUniformLocation(projProg.prog, "u_endMode"), 1);
    gl.uniform1f(gl.getUniformLocation(projProg.prog, "u_blendT"), 0.5);
    gl.uniform1f(
      gl.getUniformLocation(projProg.prog, "u_earthRadius"),
      EARTH_RADIUS_METERS,
    );
    gl.viewport(0, 0, 2, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const projRgba = new Float32Array(2 * 4);
    gl.readPixels(0, 0, 2, 1, gl.RGBA, gl.FLOAT, projRgba);
    const webgl2Projected: [number, number, number] = [
      projRgba[0],
      projRgba[1],
      projRgba[2],
    ];

    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(inTex);
    gl.deleteTexture(extTex);
    gl.deleteTexture(outTex);
    gl.deleteProgram(extProg.prog);
    gl.deleteShader(extProg.vs);
    gl.deleteShader(extProg.fs);
    gl.deleteProgram(projProg.prog);
    gl.deleteShader(projProg.vs);
    gl.deleteShader(projProg.fs);

    return {
      webgpuSupported,
      cpuExtrudedTopH: cpuExt.countryExtrudedLonLat[2],
      gpuExtrudedTopH,
      webgl2ExtrudedTopH,
      cpuProjected: [
        cpuProj.countryVertices[0],
        cpuProj.countryVertices[1],
        cpuProj.countryVertices[2],
      ],
      gpuProjected,
      webgl2Projected,
    };
  };
  (
    window as unknown as {
      __swKnnBaseShadersSmoke: () => Promise<{
        webgpuSupported: boolean;
        cpuNeighbors: number[];
        gpuNeighbors: number[];
        cpuConeLengthMeters: number;
        gpuConeLengthMeters: number;
        webgl2PairTheta: number;
        cpuPairTheta: number;
        webgl2PairSector: number;
      }>;
    }
  ).__swKnnBaseShadersSmoke = async () => {
    const degToRad = Math.PI / 180;
    const cityLonLat = new Float32Array([
      0 * degToRad,
      0 * degToRad,
      0 * degToRad,
      1 * degToRad,
      0 * degToRad,
      2 * degToRad,
      1.5 * degToRad,
      0 * degToRad,
    ]);
    const matrices64 = buildStaticCityMatrices(cityLonLat, EARTH_RADIUS_METERS);
    const matrices32 = new Float32Array(matrices64);
    const cpuOracle = computeConeLengthAndKnnBase(matrices64, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
      maxSectors: 36,
    });
    const cityCount = 4;
    const neighborLimit = cpuOracle.neighborLimit;

    let webgpuSupported = false;
    let gpuNeighbors: number[] = [];
    let gpuConeLengthMeters = 0;

    const device = await resolveSharedWebGpuDevice();
    if (device) {
      webgpuSupported = true;
      const gpu = createWebGpuFramework("test", { device });
      try {
        gpu.createStorageBuffer(
          "cityMatrices",
          matrices32.byteLength,
          matrices32,
        );
        gpu.createStorageBuffer(
          "params",
          32,
          new Uint32Array([
            cityCount,
            neighborLimit,
            36,
            0,
            cityCount,
            0,
            0,
            0,
          ]),
        );
        gpu.createStorageBuffer("tileMetrics", cityCount * cityCount * 16);
        const poolHandle = gpu.createStorageBuffer(
          "knnBasePool",
          cityCount * neighborLimit * 4,
        );
        const maxThetaHandle = gpu.createStorageBuffer(
          "maxThetaOut",
          cityCount * 4,
        );

        const wgslManifest: GeneratorManifest = {
          id: "knn-base-wgsl-eval",
          version: "1.0.0",
          kind: "gpu",
          ownerModule: "src/compute/generators/cone-length-knn-base/index.ts",
          inputs: [],
          outputs: [],
          dependencies: [],
          bindings: [
            {
              name: "cityMatrices",
              access: "read",
              format: "mat4x4<f32>",
              location: "gpu",
              bindingIndex: 0,
            },
            {
              name: "params",
              access: "read",
              format: "u32",
              location: "gpu",
              bindingIndex: 1,
            },
            {
              name: "tileMetrics",
              access: "readwrite",
              format: "u32",
              location: "gpu",
              bindingIndex: 2,
            },
            {
              name: "knnBasePool",
              access: "readwrite",
              format: "i32",
              location: "gpu",
              bindingIndex: 3,
            },
            {
              name: "maxThetaOut",
              access: "readwrite",
              format: "f32",
              location: "gpu",
              bindingIndex: 4,
            },
          ],
          scopes: ["dataset"],
          sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
          numeric: { units: "radians", precision: "f32", tolerance: 1e-5 },
          triggers: ["dataset"],
          validation: [],
        };

        const pass1 = gpu.compileFromBindingManifest(
          wgslManifest,
          knnBaseWebGpuWgsl,
          "compute_tile_metrics",
        );
        const pass2 = gpu.compileFromBindingManifest(
          wgslManifest,
          knnBaseWebGpuWgsl,
          "compact_tile_spiral",
        );
        await pass1(cityCount * cityCount);
        await pass2(cityCount);

        const poolBytes = await gpu.readbackInTestMode?.(poolHandle);
        const thetaBytes = await gpu.readbackInTestMode?.(maxThetaHandle);
        if (!poolBytes || !thetaBytes) {
          throw new Error("WebGPU readback failed");
        }
        gpuNeighbors = Array.from(
          new Int32Array(
            poolBytes.buffer,
            poolBytes.byteOffset,
            poolBytes.byteLength / 4,
          ),
        );
        const maxThetas = new Float32Array(
          thetaBytes.buffer,
          thetaBytes.byteOffset,
          thetaBytes.byteLength / 4,
        );
        const maxRad = Math.max(...Array.from(maxThetas));
        gpuConeLengthMeters = EARTH_RADIUS_METERS * Math.min(0.99, 2 * maxRad);
      } finally {
        gpu.dispose();
      }
    }

    // Evaluate WebGL2 fragment shader (`webgl2.frag`) via render-to-texture RGBA32F.
    const gl = resolveSharedWebGl2Context();
    if (!gl) {
      throw new Error("WebGL2 unavailable");
    }
    gl.getExtension("EXT_color_buffer_float");

    const matTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      4,
      cityCount,
      0,
      gl.RGBA,
      gl.FLOAT,
      matrices32,
    );

    const outTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, outTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      cityCount,
      cityCount,
      0,
      gl.RGBA,
      gl.FLOAT,
      null,
    );

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      outTex,
      0,
    );

    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      throw new Error("Failed to allocate WebGL2 shader/program");
    }
    gl.shaderSource(
      vs,
      `#version 300 es
      const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`,
    );
    gl.compileShader(vs);
    gl.shaderSource(fs, knnBaseWebGl2Frag);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      throw new Error(`webgl2.frag compile error: ${gl.getShaderInfoLog(fs)}`);
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityMatrices"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "u_cityCount"), cityCount);
    gl.uniform1i(gl.getUniformLocation(prog, "u_tileStart"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "u_maxSectors"), 36);
    gl.viewport(0, 0, cityCount, cityCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();

    const rgba = new Float32Array(cityCount * cityCount * 4);
    gl.readPixels(0, 0, cityCount, cityCount, gl.RGBA, gl.FLOAT, rgba);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(outTex);
    gl.deleteTexture(matTex);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    // Pair (origin=0, dest=1) is at pixel (x=1, y=0) => offset 4
    const webgl2PairTheta = rgba[4];
    const webgl2PairSector = rgba[5];

    return {
      webgpuSupported,
      cpuNeighbors: Array.from(cpuOracle.neighborIndexes),
      gpuNeighbors,
      cpuConeLengthMeters: cpuOracle.coneLengthMeters,
      gpuConeLengthMeters,
      webgl2PairTheta,
      cpuPairTheta: cpuOracle.neighborDistancesRadians[0],
      webgl2PairSector,
    };
  };
}
