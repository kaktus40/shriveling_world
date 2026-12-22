/**
 * @module src/workers/smoke-hook
 * Test-only browser smoke hook (`VITE_ENABLE_SMOKE_HOOK=true`) wiring the
 * module Worker `dataset.worker.ts` for Playwright E2E verification.
 */

import { createWebGpuFramework } from "../compute/gpuFramework/webgpu/index.js";
import type { GeneratorManifest } from "../contracts/index.js";
import {
  createBrowserWorkerDatasetClient,
  createDatasetController,
} from "./dataset-client.js";

/**
 * Installs `window.__swDatasetSmoke` and `window.__swWebGpuSmoke` for E2E verification.
 */
export function installDatasetSmokeHook(): void {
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
    const worker = new Worker(new URL("./dataset.worker.ts", import.meta.url), {
      type: "module",
    });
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
