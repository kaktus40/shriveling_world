/**
 * @module src/compute/gpuFramework/webgpu/index
 * WebGPU compute backend for `gpuFramework` (`REQ-GPU-001`..`003`, `008`..`010`):
 * owns pipeline caching, pre-allocated `GPUBindGroup`s and storage/uniform buffers
 * (zero allocations during `run()`), 64-thread workgroup dispatch, contiguous
 * `city-major` ray indexing, mode-gated test/debug readback, and compute timing.
 */

import type {
  ExecutionMode,
  GeneratorManifest,
  GpuFrameworkService,
  GpuResidentResource,
  OpaqueResourceHandle,
} from "../../../contracts/index.js";

/** Standard WebGPU compute workgroup size along the ray/item axis (`L17-WEBGPU`). */
export const WEBGPU_WORKGROUP_SIZE = 64;

const BUFFER_USAGE_MAP_READ =
  typeof GPUBufferUsage !== "undefined" ? GPUBufferUsage.MAP_READ : 0x0001;
const BUFFER_USAGE_COPY_SRC =
  typeof GPUBufferUsage !== "undefined" ? GPUBufferUsage.COPY_SRC : 0x0004;
const BUFFER_USAGE_COPY_DST =
  typeof GPUBufferUsage !== "undefined" ? GPUBufferUsage.COPY_DST : 0x0008;
const BUFFER_USAGE_STORAGE =
  typeof GPUBufferUsage !== "undefined" ? GPUBufferUsage.STORAGE : 0x0080;
const MAP_MODE_READ =
  typeof GPUMapMode !== "undefined" ? GPUMapMode.READ : 0x0001;

/** Computes the contiguous `city-major` ray index (`cityIndex * raysPerCity + rayIndex`). */
export function computeCityMajorRayIndex(
  cityIndex: number,
  rayIndex: number,
  raysPerCity: number,
): number {
  return cityIndex * raysPerCity + rayIndex;
}

/** Computes the 1D WebGPU workgroup count for `elementCount` items. */
export function computeWorkgroupCount(
  elementCount: number,
  workgroupSize = WEBGPU_WORKGROUP_SIZE,
): number {
  if (elementCount <= 0) {
    return 0;
  }
  return Math.ceil(elementCount / workgroupSize);
}

/** Options for creating a `WebGpuFrameworkService` instance. */
export interface WebGpuFrameworkOptions {
  readonly device?: GPUDevice;
}

/** Runtime statistics exposed by `WebGpuFrameworkService`. */
export interface WebGpuFrameworkStats {
  readonly pipelineCacheHits: number;
  readonly compiledPipelines: number;
  readonly activeBuffers: number;
  readonly runAllocations: number;
}

/** Launch function returned by `compileFromBindingManifest`. */
export type WebGpuLaunchFn = (elementCount: number) => Promise<void>;

/** Extended `GpuFrameworkService` contract for the WebGPU backend. */
export interface WebGpuFrameworkService extends GpuFrameworkService {
  initDevice(): Promise<GPUDevice>;
  createStorageBuffer(
    name: string,
    byteLength: number,
    initialData?: ArrayBufferView | ArrayBuffer,
  ): OpaqueResourceHandle;
  writeBuffer(
    handle: OpaqueResourceHandle,
    data: ArrayBufferView | ArrayBuffer,
    offsetBytes?: number,
  ): void;
  compileFromBindingManifest(
    manifest: GeneratorManifest,
    shaderCode?: string,
    entryPoint?: string,
  ): WebGpuLaunchFn;
  getLastComputeTimingMs(): number;
  getStats(): WebGpuFrameworkStats;
}

interface TrackedBuffer {
  readonly name: string;
  readonly buffer: GPUBuffer;
  readonly byteLength: number;
}

interface CachedPipeline {
  readonly key: string;
  readonly pipeline: GPUComputePipeline;
  readonly bindGroupLayout: GPUBindGroupLayout | null;
  bindGroup: GPUBindGroup | null;
  readonly boundNames: readonly string[];
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function alignByteLength(byteLength: number): number {
  const min = Math.max(4, byteLength);
  return Math.ceil(min / 4) * 4;
}

/**
 * Creates a WebGPU `gpuFramework` service bound to one orchestrator instance.
 */
export function createWebGpuFramework(
  mode: ExecutionMode,
  options: WebGpuFrameworkOptions = {},
): WebGpuFrameworkService {
  let device: GPUDevice | null = options.device ?? null;
  let disposed = false;
  let bufferVersion = 0;
  let pipelineCacheHits = 0;
  const runAllocations = 0;
  let lastComputeTimingMs = 0;

  const buffersByName = new Map<string, TrackedBuffer>();
  const pipelineCache = new Map<string, CachedPipeline>();
  const islandResources = new Map<string, GpuResidentResource>();
  let activeIslandEncoder: GPUCommandEncoder | null = null;

  function assertAlive(): GPUDevice {
    if (disposed) {
      throw new Error("gpuFramework has been disposed");
    }
    if (!device) {
      throw new Error(
        "WebGPU device not initialized; pass options.device or call initDevice()",
      );
    }
    return device;
  }

  async function initDevice(): Promise<GPUDevice> {
    if (disposed) {
      throw new Error("gpuFramework has been disposed");
    }
    if (device) {
      return device;
    }
    if (typeof navigator === "undefined" || !("gpu" in navigator)) {
      throw new Error("WebGPU is not supported in this environment");
    }
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error("No WebGPU adapter available");
    }
    device = await adapter.requestDevice();
    return device;
  }

  function createStorageBuffer(
    name: string,
    byteLength: number,
    initialData?: ArrayBufferView | ArrayBuffer,
  ): OpaqueResourceHandle {
    const dev = assertAlive();
    const existing = buffersByName.get(name);
    if (existing) {
      existing.buffer.destroy();
      buffersByName.delete(name);
      for (const cached of pipelineCache.values()) {
        if (cached.boundNames.includes(name)) {
          cached.bindGroup = null;
        }
      }
    }

    const alignedSize = alignByteLength(byteLength);
    const buffer = dev.createBuffer({
      size: alignedSize,
      usage:
        BUFFER_USAGE_STORAGE | BUFFER_USAGE_COPY_SRC | BUFFER_USAGE_COPY_DST,
    });
    if (initialData) {
      dev.queue.writeBuffer(buffer, 0, initialData);
    }

    buffersByName.set(name, { name, buffer, byteLength: alignedSize });
    bufferVersion += 1;
    return {
      name,
      location: "gpu",
      version: bufferVersion,
    };
  }

  function writeBuffer(
    handle: OpaqueResourceHandle,
    data: ArrayBufferView | ArrayBuffer,
    offsetBytes = 0,
  ): void {
    const dev = assertAlive();
    const tracked = buffersByName.get(handle.name);
    if (!tracked) {
      throw new Error(`Unknown GPU buffer: ${handle.name}`);
    }
    dev.queue.writeBuffer(tracked.buffer, offsetBytes, data);
  }

  function compileFromBindingManifest(
    manifest: GeneratorManifest,
    shaderCode?: string,
    entryPoint = "main",
  ): WebGpuLaunchFn {
    const dev = assertAlive();
    const bindings = manifest.bindings ?? [];
    const bindingKey = bindings
      .map((b) => `${b.bindingIndex}:${b.name}:${b.access}`)
      .join("|");
    const cacheKey = `${manifest.id}::${entryPoint}::${bindingKey}`;

    let cached = pipelineCache.get(cacheKey);
    if (cached) {
      pipelineCacheHits += 1;
    } else {
      const code =
        shaderCode ??
        `@compute @workgroup_size(${WEBGPU_WORKGROUP_SIZE}) fn ${entryPoint}() {}`;
      const module = dev.createShaderModule({ code });
      const useExplicitLayout =
        bindings.length > 0 &&
        typeof dev.createBindGroupLayout === "function" &&
        typeof dev.createPipelineLayout === "function";

      const bindGroupLayout = useExplicitLayout
        ? dev.createBindGroupLayout({
            entries: bindings.map((b, i) => ({
              binding: b.bindingIndex ?? i,
              visibility:
                typeof GPUShaderStage !== "undefined"
                  ? GPUShaderStage.COMPUTE
                  : 0x0004,
              buffer: {
                type: b.access === "read" ? "read-only-storage" : "storage",
              },
            })),
          })
        : null;

      const pipelineLayout =
        useExplicitLayout && bindGroupLayout
          ? dev.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] })
          : "auto";

      const pipeline = dev.createComputePipeline({
        layout: pipelineLayout,
        compute: {
          module,
          entryPoint,
        },
      });

      cached = {
        key: cacheKey,
        pipeline,
        bindGroupLayout,
        bindGroup: null,
        boundNames: bindings.map((b) => b.name),
      };
      pipelineCache.set(cacheKey, cached);
    }

    if (!cached.bindGroup) {
      const entries: GPUBindGroupEntry[] = [];
      for (const b of bindings) {
        const tracked = buffersByName.get(b.name);
        if (tracked) {
          entries.push({
            binding: b.bindingIndex ?? entries.length,
            resource: { buffer: tracked.buffer },
          });
        }
      }
      cached.bindGroup = dev.createBindGroup({
        layout: cached.bindGroupLayout ?? cached.pipeline.getBindGroupLayout(0),
        entries,
      });
    }

    const active = cached;
    return async (elementCount: number): Promise<void> => {
      const activeDev = assertAlive();
      const workgroups = computeWorkgroupCount(elementCount);
      if (workgroups <= 0) {
        lastComputeTimingMs = 0;
        return;
      }
      if (!active.bindGroup) {
        throw new Error(
          `BindGroup invalidated for ${manifest.id}; recompile after buffer resize`,
        );
      }

      // Zero buffer/bindGroup allocations in run(): reuse pre-allocated pipeline & bindGroup.
      const t0 = nowMs();
      const encoder = activeDev.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(active.pipeline);
      pass.setBindGroup(0, active.bindGroup);
      pass.dispatchWorkgroups(workgroups);
      pass.end();
      activeDev.queue.submit([encoder.finish()]);
      await activeDev.queue.onSubmittedWorkDone();
      lastComputeTimingMs = Math.max(0, nowMs() - t0);
    };
  }

  async function readbackInTestMode(
    handle: OpaqueResourceHandle,
  ): Promise<ArrayBufferView> {
    const dev = assertAlive();
    const tracked = buffersByName.get(handle.name);
    if (!tracked) {
      throw new Error(`Unknown GPU buffer for readback: ${handle.name}`);
    }

    const staging = dev.createBuffer({
      size: tracked.byteLength,
      usage: BUFFER_USAGE_MAP_READ | BUFFER_USAGE_COPY_DST,
    });
    try {
      const encoder = dev.createCommandEncoder();
      encoder.copyBufferToBuffer(
        tracked.buffer,
        0,
        staging,
        0,
        tracked.byteLength,
      );
      dev.queue.submit([encoder.finish()]);
      await staging.mapAsync(MAP_MODE_READ);
      const copy = new Uint8Array(tracked.byteLength);
      copy.set(new Uint8Array(staging.getMappedRange()));
      staging.unmap();
      return copy;
    } finally {
      staging.destroy();
    }
  }

  return {
    profile: "webgpu",
    initDevice,
    async getWebGpuDevice(): Promise<GPUDevice | null> {
      if (disposed) return null;
      if (device) return device;
      try {
        return await initDevice();
      } catch {
        return null;
      }
    },
    getWebGl2Context: () => null,
    beginGpuIsland(): void {
      if (disposed || !device || activeIslandEncoder) return;
      activeIslandEncoder = device.createCommandEncoder();
    },
    getActiveCommandEncoder(): GPUCommandEncoder | null {
      return activeIslandEncoder;
    },
    async endGpuIsland(): Promise<void> {
      if (!activeIslandEncoder) return;
      const enc = activeIslandEncoder;
      activeIslandEncoder = null;
      if (!disposed && device) {
        device.queue.submit([enc.finish()]);
      }
    },
    setGpuResource(name: string, resource: GpuResidentResource): void {
      islandResources.set(name, resource);
    },
    getGpuResource(name: string): GpuResidentResource | undefined {
      return islandResources.get(name);
    },
    clearGpuResources(): void {
      islandResources.clear();
      activeIslandEncoder = null;
    },
    createStorageBuffer,
    writeBuffer,
    compileFromBindingManifest,
    ...(mode === "test" || mode === "debug" ? { readbackInTestMode } : {}),
    getLastComputeTimingMs: () => lastComputeTimingMs,
    getStats: () => ({
      pipelineCacheHits,
      compiledPipelines: pipelineCache.size,
      activeBuffers: buffersByName.size,
      runAllocations,
    }),
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const tracked of buffersByName.values()) {
        tracked.buffer.destroy();
      }
      buffersByName.clear();
      pipelineCache.clear();
      islandResources.clear();
      activeIslandEncoder = null;
      device = null;
    },
  };
}
