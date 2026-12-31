/**
 * @module src/workers/smoke/smoke-runtime
 * Browser smoke hooks for zero-copy, scene adapters, query worker, gpuFramework, and dataset worker.
 */
import { resolveSharedWebGpuDevice } from "../../compute/gpuFramework/shared-gpu-runner.js";
import { createWebGl2Framework } from "../../compute/gpuFramework/webgl2/index.js";
import { createWebGpuFramework } from "../../compute/gpuFramework/webgpu/index.js";
import type { GeneratorManifest } from "../../contracts/index.js";
import { createZeroCopyShareHandle } from "../../scene/zero-copy.js";
import {
  createBrowserWorkerDatasetClient,
  createDatasetController,
} from "../dataset-client.js";

export function installRuntimeSmoke(): void {
  (
    window as unknown as {
      __swZeroCopySmoke: () => Promise<{
        threeWebgl2Mode: string;
        babylonWebgl2Mode: string;
        threeCrossApiFallbackMode: string;
        webgpuSupported: boolean;
        babylonWebgpuMode: string;
      }>;
    }
  ).__swZeroCopySmoke = async () => {
    // 1. Three.js WebGLRenderer sharing WebGL2RenderingContext
    const [{ WebGLRenderer }, { ThinEngine }] = await Promise.all([
      import("three"),
      import("@babylonjs/core/Engines/thinEngine.js"),
    ]);
    const threeCanvas = document.createElement("canvas");
    const threeGl = threeCanvas.getContext("webgl2");
    if (!threeGl) throw new Error("WebGL2 context unavailable for Three");
    const threeRenderer = new WebGLRenderer({
      canvas: threeCanvas,
      context: threeGl,
    });
    const threeHandle = createZeroCopyShareHandle({
      renderer: "three",
      profile: "webgl2",
      resourceId: "coneVertices",
      byteLength: 256,
      sharedGl: threeGl,
      rendererGl: threeRenderer.getContext() as WebGL2RenderingContext,
    });
    threeRenderer.dispose();

    // 2. Babylon.js ThinEngine sharing WebGL2RenderingContext
    const babylonCanvas = document.createElement("canvas");
    const babylonGl = babylonCanvas.getContext("webgl2");
    if (!babylonGl) throw new Error("WebGL2 context unavailable for Babylon");
    const babylonEngine = new ThinEngine(babylonGl, false);
    const babylonHandle = createZeroCopyShareHandle({
      renderer: "babylon",
      profile: "webgl2",
      resourceId: "coneVertices",
      byteLength: 256,
      sharedGl: babylonGl,
      rendererGl: (babylonEngine as unknown as { _gl: WebGL2RenderingContext })
        ._gl,
    });
    babylonEngine.dispose();

    // 3. Cross-API fallback (Three WebGLRenderer + WebGPU compute)
    const threeCrossApiHandle = createZeroCopyShareHandle({
      renderer: "three",
      profile: "webgpu",
      resourceId: "coneVertices",
      byteLength: 256,
      sharedDevice: {},
      webgpuRendererAvailable: false,
    });

    // 4. Babylon + WebGPU device sharing probe
    let webgpuSupported = false;
    let babylonWebgpuMode = "fallback";
    const device = await resolveSharedWebGpuDevice();
    if (device) {
      webgpuSupported = true;
      const wgHandle = createZeroCopyShareHandle({
        renderer: "babylon",
        profile: "webgpu",
        resourceId: "coneVertices",
        byteLength: 256,
        sharedDevice: device,
        rendererDevice: device,
      });
      babylonWebgpuMode = wgHandle.mode;
    }

    return {
      threeWebgl2Mode: threeHandle.mode,
      babylonWebgl2Mode: babylonHandle.mode,
      threeCrossApiFallbackMode: threeCrossApiHandle.mode,
      webgpuSupported,
      babylonWebgpuMode,
    };
  };
  (
    window as unknown as {
      __swSceneAdaptersSmoke: () => Promise<{
        threeGroups: string[];
        threeCountryKind?: string;
        babylonGroups: string[];
        babylonCountryKind?: string;
      }>;
    }
  ).__swSceneAdaptersSmoke = async () => {
    const payload = {
      countries: {
        vertices: new Float32Array([10, 20, 30, 40, 50, 60, 70, 80, 90]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
      cones: {
        vertices: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
        indices: new Uint32Array([0, 1, 2]),
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      },
      curves: {
        vertices: new Float32Array([0, 0, 0, 100, 200, 300]),
        indices: new Uint32Array([0, 1]),
      },
    };

    const [
      { Scene: ThreeScene },
      { createThreeSceneAdapter },
      { NullEngine },
      { Scene: BabylonScene },
      { createBabylonSceneAdapter },
    ] = await Promise.all([
      import("three"),
      import("../../scene/three/index.js"),
      import("@babylonjs/core/Engines/nullEngine.js"),
      import("@babylonjs/core/scene.js"),
      import("../../scene/babylon/index.js"),
    ]);

    const threeScene = new ThreeScene();
    const threeAdapter = createThreeSceneAdapter(threeScene);
    threeAdapter.resetScene();
    const threeSummary = threeAdapter.applyPublishedOutputs(payload);
    const threeCountryKind =
      threeAdapter.getPickingMetadata("sw-countries")?.kind;
    threeAdapter.dispose();

    const engine = new NullEngine();
    const babylonScene = new BabylonScene(engine);
    const babylonAdapter = createBabylonSceneAdapter(babylonScene);
    babylonAdapter.resetScene();
    const babylonSummary = babylonAdapter.applyPublishedOutputs(payload);
    const babylonCountryKind =
      babylonAdapter.getPickingMetadata("sw-countries")?.kind;
    babylonAdapter.dispose();
    babylonScene.dispose();
    engine.dispose();

    return {
      threeGroups: [...threeSummary.appliedGroups],
      threeCountryKind,
      babylonGroups: [...babylonSummary.appliedGroups],
      babylonCountryKind,
    };
  };
  (
    window as unknown as {
      __swQueryWorkerSmoke: () => Promise<{
        searchCityCodes: number[];
        inspectedCityName?: string;
      }>;
    }
  ).__swQueryWorkerSmoke = async () => {
    const worker = new Worker(new URL("../query.worker.ts", import.meta.url), {
      type: "module",
    });
    const rpc = <T>(msg: unknown) =>
      new Promise<T>((resolve) => {
        const onMsg = (ev: MessageEvent<T>) => {
          worker.removeEventListener("message", onMsg);
          resolve(ev.data);
        };
        worker.addEventListener("message", onMsg);
        worker.postMessage(msg);
      });

    await rpc({
      type: "index",
      payload: {
        cityCodes: new Int32Array([10, 20]),
        cityNames: ["Paris", "Berlin"],
        countryCodes: ["FR", "DE"],
        edgeCount: 1,
        edgeSrcIndexes: new Uint32Array([0]),
        edgeDstIndexes: new Uint32Array([1]),
        edgeYearBegin: new Int32Array([1960]),
        edgeYearEnd: new Int32Array([2020]),
        enrichmentIndex: { tables: [] },
      },
    });

    const qRes = await rpc<{
      type: "queryResult";
      results: Array<{ cityCode: number }>;
    }>({
      type: "query",
      requestId: 1,
      filter: { text: "par", countryCode: "FR", year: 2000 },
    });

    const iRes = await rpc<{
      type: "inspectResult";
      view: { cityName: string } | null;
    }>({
      type: "inspect",
      requestId: 2,
      cityCode: 10,
      year: 2000,
    });

    worker.terminate();
    return {
      searchCityCodes: qRes.results.map((r) => r.cityCode),
      inspectedCityName: iRes.view?.cityName,
    };
  };
  (
    window as unknown as {
      __swWebGl2Smoke: () => Promise<number[]>;
    }
  ).__swWebGl2Smoke = async () => {
    const gpu = createWebGl2Framework("test");
    try {
      gpu.initContext();
      gpu.createStorageBuffer("inBuf", 16, new Float32Array([1, 2, 3, 4]));
      const outHandle = gpu.createStorageBuffer("outBuf", 16);
      const manifest: GeneratorManifest = {
        id: "smoke-scale-webgl2",
        version: "1.0.0",
        kind: "gpu",
        ownerModule: "src/compute/gpuFramework/webgl2/index.ts",
        inputs: [],
        outputs: [],
        dependencies: [],
        bindings: [
          {
            name: "inBuf",
            access: "read",
            format: "f32",
            location: "gpu",
            bindingIndex: 0,
          },
          {
            name: "outBuf",
            access: "write",
            format: "f32",
            location: "gpu",
            bindingIndex: 1,
          },
        ],
        scopes: ["dataset"],
        sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
        numeric: { units: "f32", precision: "f32", tolerance: 0 },
        triggers: ["dataset"],
        validation: [],
      };
      const launch = gpu.compileFromBindingManifest(manifest, {
        vertex: `#version 300 es
          in float a_in;
          out float v_out;
          void main() {
            v_out = a_in * 2.0;
          }`,
        fragment: `#version 300 es
          precision highp float;
          void main() {}`,
        varyings: ["v_out"],
        inputAttribName: "a_in",
      });
      await launch(4);
      if (!gpu.readbackInTestMode) {
        throw new Error("readbackInTestMode unavailable");
      }
      const bytes = await gpu.readbackInTestMode(outHandle);
      const out = new Float32Array(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength / 4,
      );
      return Array.from(out);
    } finally {
      gpu.dispose();
    }
  };
  (
    window as unknown as {
      __swWebGpuSmoke: (device: GPUDevice) => Promise<number[]>;
    }
  ).__swWebGpuSmoke = async (device: GPUDevice) => {
    const gpu = createWebGpuFramework("test", { device });
    try {
      gpu.createStorageBuffer("inBuf", 16, new Uint32Array([5, 10, 15, 20]));
      const outHandle = gpu.createStorageBuffer("outBuf", 16);
      const manifest: GeneratorManifest = {
        id: "smoke-scale",
        version: "1.0.0",
        kind: "gpu",
        ownerModule: "src/compute/gpuFramework/webgpu/index.ts",
        inputs: [],
        outputs: [],
        dependencies: [],
        bindings: [
          {
            name: "inBuf",
            access: "read",
            format: "u32",
            location: "gpu",
            bindingIndex: 0,
          },
          {
            name: "outBuf",
            access: "write",
            format: "u32",
            location: "gpu",
            bindingIndex: 1,
          },
        ],
        scopes: ["dataset"],
        sizePolicy: { mode: "fixedMax", owner: "gpuFramework" },
        numeric: { units: "u32", precision: "f32", tolerance: 0 },
        triggers: ["dataset"],
        validation: [],
      };
      const wgsl = `
        @group(0) @binding(0) var<storage, read> inBuf : array<u32>;
        @group(0) @binding(1) var<storage, read_write> outBuf : array<u32>;
        @compute @workgroup_size(64)
        fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
          if (gid.x < 4u) {
            outBuf[gid.x] = inBuf[gid.x] * 2u;
          }
        }
      `;
      const launch = gpu.compileFromBindingManifest(manifest, wgsl);
      await launch(4);
      if (!gpu.readbackInTestMode) {
        throw new Error("readbackInTestMode unavailable");
      }
      const bytes = await gpu.readbackInTestMode(outHandle);
      const out = new Uint32Array(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength / 4,
      );
      return Array.from(out);
    } finally {
      gpu.dispose();
    }
  };
  (
    window as unknown as {
      __swDatasetSmoke: () => Promise<{
        firstCityCode: number;
        phases: string[];
      }>;
    }
  ).__swDatasetSmoke = async () => {
    const phases: string[] = [];
    const worker = new Worker(
      new URL("../dataset.worker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    const client = createBrowserWorkerDatasetClient(worker, (phase) => {
      phases.push(phase);
    });
    const controller = createDatasetController({ client });

    try {
      const result = await controller.loadDataset({
        csvFiles: [
          {
            name: "cities.csv",
            content:
              "cityCode,cityName,latitude,longitude\n20,Lyon,45.76,4.83\n10,Paris,48.85,2.35\n",
          },
          {
            name: "modes.csv",
            content: "name,code,terrestrial\nRoad,1,1\n",
          },
          {
            name: "speeds.csv",
            content: "year,transportModeCode,speedKPH\n1950,1,40\n",
          },
          {
            name: "network.csv",
            content:
              "eYearBegin,eYearEnd,cityCodeOri,cityCodeDes,transportModeCode\n1950,,10,20,1\n",
          },
        ],
      });
      return {
        firstCityCode: result.prepared.cityCodes[0],
        phases,
      };
    } finally {
      controller.dispose();
    }
  };
}
