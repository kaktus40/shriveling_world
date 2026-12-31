/**
 * @module src/workers/smoke/smoke-parity20
 * Browser E2E B1 20-city parity campaign hook (__swParity20Smoke).
 */

import { compareConeIntersections } from "../../compute/benchmarks/cone-parity-bench.js";
import { buildParity20Dataset } from "../../compute/benchmarks/parity-20-campaign.js";
import { computeConeIntersectionsExhaustive } from "../../compute/generators/cone-intersections-exhaustive/generator.js";
import coneO7Wgsl from "../../compute/generators/cone-intersections-o7/shaders/webgpu.wgsl?raw";
import { computeConeLengthAndKnnBase } from "../../compute/generators/cone-length-knn-base/generator.js";
import { computeCountryExtrusion } from "../../compute/generators/country-extrusion/generator.js";
import countryExtrusionWgsl from "../../compute/generators/country-extrusion/shaders/webgpu.wgsl?raw";
import { projectCountryVertices } from "../../compute/generators/country-projection/generator.js";
import countryProjectionWgsl from "../../compute/generators/country-projection/shaders/webgpu.wgsl?raw";
import { computeCurveBaseControls } from "../../compute/generators/curve-base-controls/generator.js";
import { computeCurveHeightPrecompute } from "../../compute/generators/curve-height-precompute/generator.js";
import curveHeightWgsl from "../../compute/generators/curve-height-precompute/shaders/webgpu.wgsl?raw";
import { buildEdgeTransportAtlas } from "../../compute/generators/edge-transport-atlas/generator.js";
import { computeRawCones } from "../../compute/generators/raw-cones/generator.js";
import { computeSpeedAlphaTable } from "../../compute/generators/speed-alpha-table/generator.js";
import { buildStaticCityMatrices } from "../../compute/generators/static-city-matrices/generator.js";
import { resolveSharedWebGpuDevice } from "../../compute/gpuFramework/shared-gpu-runner.js";
import { EARTH_RADIUS_METERS } from "../../contracts/index.js";
import { runParity20WebGl2Pass } from "./smoke-parity20-webgl2.js";

export function installParity20Smoke(): void {
  (
    window as unknown as {
      __swParity20Smoke: () => Promise<{
        cityCount: number;
        sampledYearsCount: number;
        webgpuSupported: boolean;
        webgpuConeMismatches: number;
        webgpuConeMaxErr: number;
        webgpuCurveMaxErr: number;
        webgpuCountryMaxErr: number;
        webgl2ConeMismatches: number;
        webgl2ConeMaxErr: number;
        webgl2CurveMaxErr: number;
        webgl2CountryMaxErr: number;
        totalGpuMs: number;
        totalWebgl2Ms: number;
      }>;
    }
  ).__swParity20Smoke = async () => {
    const ds = buildParity20Dataset(42);
    const C = ds.cityCount;
    const N = 72;
    const kMax = 8;

    const cityNedToEcef = buildStaticCityMatrices(
      ds.cityLonLatRadians,
      EARTH_RADIUS_METERS,
    );
    const matrices32 = new Float32Array(cityNedToEcef);
    const knnBase = computeConeLengthAndKnnBase(cityNedToEcef, {
      earthRadiusMeters: EARTH_RADIUS_METERS,
    });
    const speedTable = computeSpeedAlphaTable({
      firstYear: ds.firstYear,
      lastYear: ds.lastYear,
      roadModeDenseIndex: 0,
      modes: ds.modes,
      speedSeries: ds.speedSeries,
    });
    const atlas = buildEdgeTransportAtlas({
      cityCount: C,
      cityNedToEcef,
      modeTerrestrial: ds.modeTerrestrial,
      edges: ds.edges,
    });
    const knnK = new Int32Array(C * kMax);
    for (let c = 0; c < C; c += 1) {
      for (let k = 0; k < kMax; k += 1) {
        knnK[c * kMax + k] =
          knnBase.neighborIndexes[c * knnBase.neighborLimit + k];
      }
    }

    const baseControls = computeCurveBaseControls({
      curveEdgeCount: atlas.curveEdgeCount,
      curveOriginIndexes: atlas.curveOriginIndexes,
      curveDestIndexes: atlas.curveDestIndexes,
      cityNedToEcef,
    });
    const cpuHeights = computeCurveHeightPrecompute({
      curveEdgeCount: atlas.curveEdgeCount,
      curveYearBegin: atlas.curveYearBegin,
      curveYearEnd: atlas.curveYearEnd,
      curveModeDenseIndexes: atlas.curveModeDenseIndexes,
      curveThetaRadians: atlas.curveThetaRadians,
      curveBaseControls: baseControls.curveBaseControls,
      annualGlobals: speedTable.annualGlobals,
      modeSpeedMps: speedTable.modeSpeedMps,
      modeCount: speedTable.modeCount,
      firstYear: ds.firstYear,
      lastYear: ds.lastYear,
    });

    const cpuCountryExt = computeCountryExtrusion({
      vertexCount: C,
      countryInputVertices: ds.countryInputVertices,
      extrusion: 25_000,
    });
    const cpuCountryProj = projectCountryVertices({
      vertexCount: C,
      countryExtrudedLonLat: cpuCountryExt.countryExtrudedLonLat,
      projection: { start: "globe", end: "equirectangular", percent: 50 },
    });

    let webgpuSupported = false;
    let webgpuConeMismatches = 0;
    let webgpuConeMaxErr = 0;
    let webgpuCurveMaxErr = 0;
    let webgpuCountryMaxErr = 0;
    let totalGpuMs = 0;

    if ("gpu" in navigator) {
      const device = await resolveSharedWebGpuDevice();
      if (device) {
        webgpuSupported = true;
        const tGpu0 = performance.now();

        // 1. Curve height precompute across all edges & years
        const edgeMeta = new Int32Array(atlas.curveEdgeCount * 4);
        const edgeMetaF = new Float32Array(edgeMeta.buffer);
        for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
          edgeMeta[e * 4 + 0] = atlas.curveYearBegin[e];
          edgeMeta[e * 4 + 1] = atlas.curveYearEnd[e];
          edgeMeta[e * 4 + 2] = atlas.curveModeDenseIndexes[e];
          edgeMetaF[e * 4 + 3] = atlas.curveThetaRadians[e];
        }
        const ctrlBuf = device.createBuffer({
          size: baseControls.curveBaseControls.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(ctrlBuf, 0, baseControls.curveBaseControls);
        const metaBuf = device.createBuffer({
          size: edgeMeta.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(metaBuf, 0, edgeMeta);
        const agBuf = device.createBuffer({
          size: speedTable.annualGlobals.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(agBuf, 0, speedTable.annualGlobals);
        const msBuf = device.createBuffer({
          size: speedTable.modeSpeedMps.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(msBuf, 0, speedTable.modeSpeedMps);
        const hOutBuf = device.createBuffer({
          size: cpuHeights.curveHeightByEdgeYear.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const hReadBuf = device.createBuffer({
          size: cpuHeights.curveHeightByEdgeYear.byteLength,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const hParams = new ArrayBuffer(32);
        new Uint32Array(hParams, 0, 4).set([
          atlas.curveEdgeCount,
          ds.yearCount,
          speedTable.modeCount,
          0,
        ]);
        new Int32Array(hParams, 12, 1)[0] = ds.firstYear;
        new Float32Array(hParams, 16, 1)[0] = EARTH_RADIUS_METERS;
        const hParamsBuf = device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(hParamsBuf, 0, hParams);

        const hMod = device.createShaderModule({ code: curveHeightWgsl });
        const hPipe = device.createComputePipeline({
          layout: "auto",
          compute: { module: hMod, entryPoint: "main" },
        });
        const hBg = device.createBindGroup({
          layout: hPipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: ctrlBuf } },
            { binding: 1, resource: { buffer: metaBuf } },
            { binding: 2, resource: { buffer: agBuf } },
            { binding: 3, resource: { buffer: msBuf } },
            { binding: 4, resource: { buffer: hParamsBuf } },
            { binding: 5, resource: { buffer: hOutBuf } },
          ],
        });
        const hEnc = device.createCommandEncoder();
        const hPass = hEnc.beginComputePass();
        hPass.setPipeline(hPipe);
        hPass.setBindGroup(0, hBg);
        hPass.dispatchWorkgroups(
          Math.ceil((atlas.curveEdgeCount * ds.yearCount) / 64),
        );
        hPass.end();
        hEnc.copyBufferToBuffer(hOutBuf, 0, hReadBuf, 0, hOutBuf.size);
        device.queue.submit([hEnc.finish()]);
        await hReadBuf.mapAsync(GPUMapMode.READ);
        const gpuHeights = new Float32Array(hReadBuf.getMappedRange().slice(0));
        hReadBuf.unmap();

        for (const y of ds.sampledYears) {
          const yi = y - ds.firstYear;
          for (let e = 0; e < atlas.curveEdgeCount; e += 1) {
            const idx = e * ds.yearCount + yi;
            const diff = Math.abs(
              gpuHeights[idx] - cpuHeights.curveHeightByEdgeYear[idx],
            );
            if (diff > webgpuCurveMaxErr) webgpuCurveMaxErr = diff;
          }
        }
        ctrlBuf.destroy();
        metaBuf.destroy();
        agBuf.destroy();
        msBuf.destroy();
        hOutBuf.destroy();
        hReadBuf.destroy();
        hParamsBuf.destroy();

        // 2. Country extrusion + projection
        const cInBuf = device.createBuffer({
          size: ds.countryInputVertices.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(cInBuf, 0, ds.countryInputVertices);
        const cExtBuf = device.createBuffer({
          size: ds.countryInputVertices.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        const cExtP = new ArrayBuffer(16);
        new Uint32Array(cExtP, 0, 1)[0] = C;
        new Float32Array(cExtP, 4, 1)[0] = 25_000;
        const cExtPBuf = device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(cExtPBuf, 0, cExtP);

        const cOutBuf = device.createBuffer({
          size: C * 3 * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const cOutRead = device.createBuffer({
          size: C * 3 * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const cProjP = new ArrayBuffer(32);
        new Uint32Array(cProjP, 0, 3).set([C, 0, 1]);
        new Float32Array(cProjP, 12, 2).set([0.5, EARTH_RADIUS_METERS]);
        const cProjPBuf = device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(cProjPBuf, 0, cProjP);

        const cExtPipe = device.createComputePipeline({
          layout: "auto",
          compute: {
            module: device.createShaderModule({ code: countryExtrusionWgsl }),
            entryPoint: "main",
          },
        });
        const cProjPipe = device.createComputePipeline({
          layout: "auto",
          compute: {
            module: device.createShaderModule({ code: countryProjectionWgsl }),
            entryPoint: "main",
          },
        });
        const cEnc = device.createCommandEncoder();
        const cp1 = cEnc.beginComputePass();
        cp1.setPipeline(cExtPipe);
        cp1.setBindGroup(
          0,
          device.createBindGroup({
            layout: cExtPipe.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: cInBuf } },
              { binding: 1, resource: { buffer: cExtBuf } },
              { binding: 2, resource: { buffer: cExtPBuf } },
            ],
          }),
        );
        cp1.dispatchWorkgroups(Math.ceil(C / 64));
        cp1.end();
        const cp2 = cEnc.beginComputePass();
        cp2.setPipeline(cProjPipe);
        cp2.setBindGroup(
          0,
          device.createBindGroup({
            layout: cProjPipe.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: cExtBuf } },
              { binding: 1, resource: { buffer: cOutBuf } },
              { binding: 2, resource: { buffer: cProjPBuf } },
            ],
          }),
        );
        cp2.dispatchWorkgroups(Math.ceil(C / 64));
        cp2.end();
        cEnc.copyBufferToBuffer(cOutBuf, 0, cOutRead, 0, cOutBuf.size);
        device.queue.submit([cEnc.finish()]);
        await cOutRead.mapAsync(GPUMapMode.READ);
        const gpuCountryOut = new Float32Array(
          cOutRead.getMappedRange().slice(0),
        );
        cOutRead.unmap();
        for (let i = 0; i < C * 3; i += 1) {
          const diff = Math.abs(
            gpuCountryOut[i] - cpuCountryProj.countryVertices[i],
          );
          if (diff > webgpuCountryMaxErr) webgpuCountryMaxErr = diff;
        }
        cInBuf.destroy();
        cExtBuf.destroy();
        cExtPBuf.destroy();
        cOutBuf.destroy();
        cOutRead.destroy();
        cProjPBuf.destroy();

        // 3. Cone O7 across all 10 sampled years
        const matBuf = device.createBuffer({
          size: matrices32.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(matBuf, 0, matrices32);
        const knnBuf = device.createBuffer({
          size: knnK.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(knnBuf, 0, knnK);
        const rimBuf = device.createBuffer({
          size: C * N * 4 * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        const tOutBuf = device.createBuffer({
          size: C * N * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const tReadBuf = device.createBuffer({
          size: C * N * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const o7Pipe = device.createComputePipeline({
          layout: "auto",
          compute: {
            module: device.createShaderModule({ code: coneO7Wgsl }),
            entryPoint: "main",
          },
        });
        const o7Bg = device.createBindGroup({
          layout: o7Pipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: matBuf } },
            { binding: 1, resource: { buffer: rimBuf } },
            { binding: 2, resource: { buffer: knnBuf } },
            { binding: 3, resource: { buffer: tOutBuf } },
          ],
        });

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
          device.queue.writeBuffer(rimBuf, 0, raw.rawConeRimEcef);
          const enc = device.createCommandEncoder();
          const pass = enc.beginComputePass();
          pass.setPipeline(o7Pipe);
          pass.setBindGroup(0, o7Bg);
          pass.dispatchWorkgroups(Math.ceil((C * N) / 64));
          pass.end();
          enc.copyBufferToBuffer(tOutBuf, 0, tReadBuf, 0, tOutBuf.size);
          device.queue.submit([enc.finish()]);
          await tReadBuf.mapAsync(GPUMapMode.READ);
          const gpuT = new Float32Array(tReadBuf.getMappedRange().slice(0));
          tReadBuf.unmap();
          const cmp = compareConeIntersections(
            cpuExh.tConesMeters,
            gpuT,
            100.0,
          );
          webgpuConeMismatches += cmp.mismatches;
          if (cmp.maxErrorMeters > webgpuConeMaxErr) {
            webgpuConeMaxErr = cmp.maxErrorMeters;
          }
        }
        matBuf.destroy();
        knnBuf.destroy();
        rimBuf.destroy();
        tOutBuf.destroy();
        tReadBuf.destroy();
        totalGpuMs = performance.now() - tGpu0;
      }
    }

    const {
      webgl2ConeMismatches,
      webgl2ConeMaxErr,
      webgl2CurveMaxErr,
      webgl2CountryMaxErr,
      totalWebgl2Ms,
    } = runParity20WebGl2Pass({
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
    });

    return {
      cityCount: C,
      sampledYearsCount: ds.sampledYears.length,
      webgpuSupported,
      webgpuConeMismatches,
      webgpuConeMaxErr,
      webgpuCurveMaxErr,
      webgpuCountryMaxErr,
      webgl2ConeMismatches,
      webgl2ConeMaxErr,
      webgl2CurveMaxErr,
      webgl2CountryMaxErr,
      totalGpuMs,
      totalWebgl2Ms,
    };
  };
}
