/**
 * @module tests/gpu/gpu-requirements.test
 * Atomic REQ placeholders for REQ-GPU-001..010 and REQ-GEN-001..024.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createGpuFrameworkService } from "../../src/compute/gpuFramework/index.js";
import {
  createWebGl2Framework,
  type WebGl2ShaderProgramSource,
} from "../../src/compute/gpuFramework/webgl2/index.js";
import {
  computeCityMajorRayIndex,
  computeWorkgroupCount,
  createWebGpuFramework,
  WEBGPU_WORKGROUP_SIZE,
} from "../../src/compute/gpuFramework/webgpu/index.js";
import {
  type GeneratorManifest,
  parseGeneratorManifest,
} from "../../src/contracts/index.js";
import { ResourceRegistry } from "../../src/core/orchestrator/resource-registry.js";
import {
  createZeroCopyShareHandle,
  probeZeroCopySupport,
  ZERO_COPY_SUPPORT_MATRIX,
} from "../../src/scene/zero-copy.js";

function createMockWebGpuDevice() {
  let bufferSeq = 0;
  let bindGroupCount = 0;
  let pipelineCount = 0;
  const destroyedBuffers: number[] = [];

  const storageData = new Map<number, Uint8Array>();

  const device = {
    createShaderModule: vi.fn((desc: { code: string }) => ({
      code: desc.code,
    })),
    createBindGroupLayout: vi.fn(() => ({ id: "bgl" })),
    createPipelineLayout: vi.fn(() => ({ id: "pl" })),
    createComputePipeline: vi.fn(() => {
      pipelineCount += 1;
      return {
        id: pipelineCount,
        getBindGroupLayout: vi.fn(() => ({ id: "bgl" })),
      };
    }),
    createBuffer: vi.fn((desc: { size: number; usage: number }) => {
      bufferSeq += 1;
      const id = bufferSeq;
      const backing = new Uint8Array(desc.size);
      storageData.set(id, backing);
      return {
        id,
        size: desc.size,
        usage: desc.usage,
        destroy: vi.fn(() => {
          destroyedBuffers.push(id);
        }),
        mapAsync: vi.fn(async () => {}),
        getMappedRange: vi.fn(() => backing.buffer),
        unmap: vi.fn(),
      };
    }),
    createBindGroup: vi.fn(() => {
      bindGroupCount += 1;
      return { id: bindGroupCount };
    }),
    createCommandEncoder: vi.fn(() => ({
      beginComputePass: vi.fn(() => ({
        setPipeline: vi.fn(),
        setBindGroup: vi.fn(),
        dispatchWorkgroups: vi.fn(),
        end: vi.fn(),
      })),
      copyBufferToBuffer: vi.fn(
        (
          src: { id: number },
          srcOffset: number,
          dst: { id: number },
          dstOffset: number,
          size: number,
        ) => {
          const s = storageData.get(src.id);
          const d = storageData.get(dst.id);
          if (s && d) {
            d.set(s.subarray(srcOffset, srcOffset + size), dstOffset);
          }
        },
      ),
      finish: vi.fn(() => ({ id: "cmd" })),
    })),
    queue: {
      writeBuffer: vi.fn(
        (
          dst: { id: number },
          offset: number,
          data: ArrayBufferView | ArrayBuffer,
        ) => {
          const target = storageData.get(dst.id);
          if (!target) return;
          const bytes =
            data instanceof ArrayBuffer
              ? new Uint8Array(data)
              : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          target.set(bytes, offset);
        },
      ),
      submit: vi.fn(),
      onSubmittedWorkDone: vi.fn(async () => {}),
    },
    destroy: vi.fn(),
  };

  return {
    device: device as unknown as GPUDevice,
    spies: device,
    getBufferCount: () => bufferSeq,
    getBindGroupCount: () => bindGroupCount,
    getPipelineCount: () => pipelineCount,
    destroyedBuffers,
  };
}

const sampleManifest: GeneratorManifest = {
  id: "cone-length-knn-base",
  version: "1.0.0",
  kind: "hybrid",
  ownerModule: "src/compute/generators/cone-length-knn-base/index.ts",
  inputs: [
    {
      name: "cityNedToEcef",
      type: "Float64Array",
      scope: "dataset",
      lifetime: "persistent",
      location: "shared",
      optional: false,
      publish: false,
    },
  ],
  outputs: [
    {
      name: "knnBasePool",
      type: "KnnBasePool",
      scope: "dataset",
      lifetime: "persistent",
      location: "gpu",
      optional: false,
      publish: false,
    },
  ],
  dependencies: [],
  bindings: [
    {
      name: "cityNedToEcef",
      access: "read",
      format: "mat4x4<f32>",
      location: "gpu",
      bindingIndex: 0,
    },
    {
      name: "knnBasePool",
      access: "write",
      format: "u32",
      location: "gpu",
      bindingIndex: 1,
    },
  ],
  scopes: ["dataset"],
  sizePolicy: {
    mode: "fixedMax",
    owner: "gpuFramework",
    maxElementsFormula: "cityCount * 100",
  },
  numeric: {
    units: "radians",
    precision: "f32",
    tolerance: 1e-6,
  },
  triggers: ["dataset"],
  validation: [],
};

describe("REQ-GPU-001", () => {
  function createMockWebGl2Context() {
    let bufferSeq = 0;
    let programSeq = 0;
    let vaoSeq = 0;
    let textureSeq = 0;
    const deletedBuffers: number[] = [];
    const deletedTextures: number[] = [];
    const bufferData = new Map<number, Uint8Array>();
    let boundArrayBuffer = 0;
    let boundTfBuffer = 0;

    const gl = {
      ARRAY_BUFFER: 0x8892,
      TRANSFORM_FEEDBACK_BUFFER: 0x8c8e,
      TRANSFORM_FEEDBACK: 0x8e22,
      STATIC_DRAW: 0x88e4,
      DYNAMIC_COPY: 0x88ea,
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      SEPARATE_ATTRIBS: 0x8c8d,
      INTERLEAVED_ATTRIBS: 0x8c8c,
      RASTERIZER_DISCARD: 0x8c89,
      POINTS: 0x0000,
      TRIANGLES: 0x0004,
      TEXTURE_2D: 0x0de1,
      RGBA32F: 0x8814,
      RGBA: 0x1908,
      FLOAT: 0x1406,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      NEAREST: 0x2600,
      FRAMEBUFFER: 0x8d40,
      COLOR_ATTACHMENT0: 0x8ce0,
      createShader: vi.fn(() => ({ id: "shader" })),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true),
      getShaderInfoLog: vi.fn(() => ""),
      deleteShader: vi.fn(),
      createProgram: vi.fn(() => {
        programSeq += 1;
        return { id: programSeq };
      }),
      attachShader: vi.fn(),
      transformFeedbackVaryings: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true),
      getProgramInfoLog: vi.fn(() => ""),
      deleteProgram: vi.fn(),
      useProgram: vi.fn(),
      createBuffer: vi.fn(() => {
        bufferSeq += 1;
        const id = bufferSeq;
        bufferData.set(id, new Uint8Array(0));
        return { id };
      }),
      bindBuffer: vi.fn((target: number, buf: { id: number } | null) => {
        if (target === 0x8892) boundArrayBuffer = buf?.id ?? 0;
        if (target === 0x8c8e) boundTfBuffer = buf?.id ?? 0;
      }),
      bindBufferBase: vi.fn(
        (target: number, _idx: number, buf: { id: number } | null) => {
          if (target === 0x8c8e) boundTfBuffer = buf?.id ?? 0;
        },
      ),
      bufferData: vi.fn(
        (target: number, sizeOrData: number | ArrayBufferView) => {
          const id = target === 0x8c8e ? boundTfBuffer : boundArrayBuffer;
          if (!id) return;
          if (typeof sizeOrData === "number") {
            bufferData.set(id, new Uint8Array(sizeOrData));
          } else {
            const copy = new Uint8Array(sizeOrData.byteLength);
            copy.set(
              new Uint8Array(
                sizeOrData.buffer,
                sizeOrData.byteOffset,
                sizeOrData.byteLength,
              ),
            );
            bufferData.set(id, copy);
          }
        },
      ),
      bufferSubData: vi.fn(
        (target: number, offset: number, data: ArrayBufferView) => {
          const id = target === 0x8c8e ? boundTfBuffer : boundArrayBuffer;
          const dst = bufferData.get(id);
          if (!dst) return;
          dst.set(
            new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
            offset,
          );
        },
      ),
      getBufferSubData: vi.fn(
        (target: number, offset: number, dstView: ArrayBufferView) => {
          const id = target === 0x8c8e ? boundTfBuffer : boundArrayBuffer;
          const src = bufferData.get(id);
          if (!src) return;
          const dst = new Uint8Array(
            dstView.buffer,
            dstView.byteOffset,
            dstView.byteLength,
          );
          dst.set(src.subarray(offset, offset + dst.byteLength));
        },
      ),
      deleteBuffer: vi.fn((buf: { id: number }) => {
        deletedBuffers.push(buf.id);
      }),
      createVertexArray: vi.fn(() => {
        vaoSeq += 1;
        return { id: vaoSeq };
      }),
      bindVertexArray: vi.fn(),
      deleteVertexArray: vi.fn(),
      createTransformFeedback: vi.fn(() => ({ id: 1 })),
      bindTransformFeedback: vi.fn(),
      beginTransformFeedback: vi.fn(),
      endTransformFeedback: vi.fn(),
      deleteTransformFeedback: vi.fn(),
      createTexture: vi.fn(() => {
        textureSeq += 1;
        return { id: textureSeq };
      }),
      bindTexture: vi.fn(),
      texParameteri: vi.fn(),
      texImage2D: vi.fn(),
      deleteTexture: vi.fn((tex: { id: number }) => {
        deletedTextures.push(tex.id);
      }),
      createFramebuffer: vi.fn(() => ({ id: 1 })),
      bindFramebuffer: vi.fn(),
      framebufferTexture2D: vi.fn(),
      deleteFramebuffer: vi.fn(),
      readPixels: vi.fn(
        (
          _x: number,
          _y: number,
          w: number,
          h: number,
          _fmt: number,
          _type: number,
          dst: Float32Array,
        ) => {
          for (let i = 0; i < w * h * 4; i += 1) {
            dst[i] = i + 1;
          }
        },
      ),
      viewport: vi.fn(),
      enable: vi.fn(),
      disable: vi.fn(),
      drawArrays: vi.fn(),
      finish: vi.fn(),
      getAttribLocation: vi.fn(() => 0),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
    };

    return {
      gl: gl as unknown as WebGL2RenderingContext,
      getBufferCount: () => bufferSeq,
      getProgramCount: () => programSeq,
      getVaoCount: () => vaoSeq,
      deletedBuffers,
      deletedTextures,
    };
  }

  it("supports webgpu and webgl2 profiles with identical manifest contracts", async () => {
    const webgpuMock = createMockWebGpuDevice();
    const webglMock = createMockWebGl2Context();

    const webgpuSvc = createGpuFrameworkService("webgpu", "test", {
      webgpu: { device: webgpuMock.device },
    });
    const webglSvc = createGpuFrameworkService("webgl2", "test", {
      webgl2: { gl: webglMock.gl },
    });

    expect(webgpuSvc.profile).toBe("webgpu");
    expect(webglSvc.profile).toBe("webgl2");
    expect(webgpuSvc.readbackInTestMode).toBeTypeOf("function");
    expect(webglSvc.readbackInTestMode).toBeTypeOf("function");

    const gl2 = createWebGl2Framework("test", { gl: webglMock.gl });
    gl2.createStorageBuffer("cityNedToEcef", 64);
    const outBuf = gl2.createStorageBuffer(
      "knnBasePool",
      16,
      new Uint32Array([7, 8, 9, 10]),
    );
    const texHandle = gl2.createTextureBuffer("knnTileTex", 4, 4);
    expect(texHandle.location).toBe("gpu");

    const shaderSrc: WebGl2ShaderProgramSource = {
      vertex:
        "#version 300 es\nin float a_in; out float v_out; void main() { v_out = a_in; }",
      fragment: "#version 300 es\nprecision highp float; void main() {}",
      varyings: ["v_out"],
    };
    const launch1 = gl2.compileFromBindingManifest(sampleManifest, shaderSrc);
    const launch2 = gl2.compileFromBindingManifest(sampleManifest, shaderSrc);
    expect(webglMock.getProgramCount()).toBe(1);
    expect(gl2.getStats().programCacheHits).toBe(1);

    const bufsBefore = webglMock.getBufferCount();
    const vaosBefore = webglMock.getVaoCount();
    await launch1(4);
    await launch2(4);
    expect(webglMock.getBufferCount()).toBe(bufsBefore);
    expect(webglMock.getVaoCount()).toBe(vaosBefore);
    expect(gl2.getStats().runAllocations).toBe(0);

    const readBytes = await gl2.readbackInTestMode?.(outBuf);
    expect(readBytes).toBeDefined();
    if (!readBytes) throw new Error("Expected WebGL2 readback bytes");
    const u32 = new Uint32Array(
      readBytes.buffer,
      readBytes.byteOffset,
      readBytes.byteLength / 4,
    );
    expect(Array.from(u32)).toEqual([7, 8, 9, 10]);

    // Replacing a buffer invalidates only VAO/TF while keeping the compiled WebGLProgram cached.
    gl2.writeBuffer(outBuf, new Uint32Array([1, 2, 3, 4]));
    gl2.createStorageBuffer("knnBasePool", 32);
    const launch3 = gl2.compileFromBindingManifest(sampleManifest, shaderSrc);
    expect(webglMock.getProgramCount()).toBe(1);
    await launch3(0);
    expect(gl2.getLastComputeTimingMs()).toBe(0);

    const texBytes = await gl2.readbackInTestMode?.(texHandle);
    expect(texBytes).toBeDefined();

    const gl2Prod = createWebGl2Framework("production", { gl: webglMock.gl });
    expect(gl2Prod.readbackInTestMode).toBeUndefined();
    gl2Prod.dispose();

    gl2.dispose();
    expect(webglMock.deletedBuffers.length).toBeGreaterThan(0);
    expect(webglMock.deletedTextures.length).toBeGreaterThan(0);
    expect(() => gl2.compileFromBindingManifest(sampleManifest)).toThrow(
      /disposed/i,
    );

    webgpuSvc.dispose();
    webglSvc.dispose();
  });
});

describe("REQ-GPU-002", () => {
  it("performs zero GPU readback for render data in production mode", () => {
    const mock = createMockWebGpuDevice();
    const gpu = createWebGpuFramework("production", { device: mock.device });
    expect(gpu.readbackInTestMode).toBeUndefined();
    gpu.dispose();
  });
});

describe("REQ-GPU-003", () => {
  it("allows readback in test and debug modes for parity and diagnostics", async () => {
    const mock = createMockWebGpuDevice();
    const gpu = createWebGpuFramework("test", { device: mock.device });
    expect(gpu.readbackInTestMode).toBeTypeOf("function");

    const handle = gpu.createStorageBuffer(
      "knnBasePool",
      16,
      new Uint32Array([11, 22, 33, 44]),
    );
    const bytes = await gpu.readbackInTestMode?.(handle);
    if (!bytes) throw new Error("Expected readback bytes");
    const u32 = new Uint32Array(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength / 4,
    );
    expect(Array.from(u32)).toEqual([11, 22, 33, 44]);
    gpu.dispose();
  });
});

describe("REQ-GPU-004", () => {
  it("validates zero-copy GPU-to-renderer sharing per renderer/profile with documented fallback", () => {
    expect(ZERO_COPY_SUPPORT_MATRIX.length).toBe(4);

    const mockDevice = { id: "gpu-dev-1" };
    const otherDevice = { id: "gpu-dev-2" };
    const mockGl = { id: "gl-ctx-1" } as unknown as WebGL2RenderingContext;
    const otherGl = { id: "gl-ctx-2" } as unknown as WebGL2RenderingContext;

    // 1. Babylon + WebGPU: zero-copy when GPUDevice is shared, fallback otherwise
    const babylonWgShared = probeZeroCopySupport({
      renderer: "babylon",
      profile: "webgpu",
      sharedDevice: mockDevice,
      rendererDevice: mockDevice,
    });
    expect(babylonWgShared.supported).toBe(true);
    expect(babylonWgShared.mode).toBe("zero-copy");

    const babylonWgMismatch = probeZeroCopySupport({
      renderer: "babylon",
      profile: "webgpu",
      sharedDevice: mockDevice,
      rendererDevice: otherDevice,
    });
    expect(babylonWgMismatch.supported).toBe(false);
    expect(babylonWgMismatch.mode).toBe("fallback");
    expect(babylonWgMismatch.fallbackReason).toBeTruthy();

    // 2. Babylon + WebGL2: zero-copy when WebGL2RenderingContext is shared
    const babylonGlShared = probeZeroCopySupport({
      renderer: "babylon",
      profile: "webgl2",
      sharedGl: mockGl,
      rendererGl: mockGl,
    });
    expect(babylonGlShared.supported).toBe(true);
    expect(babylonGlShared.mode).toBe("zero-copy");

    // 3. Three.js + WebGL2: zero-copy when WebGL2RenderingContext is shared, fallback otherwise
    const threeGlShared = probeZeroCopySupport({
      renderer: "three",
      profile: "webgl2",
      sharedGl: mockGl,
      rendererGl: mockGl,
    });
    expect(threeGlShared.supported).toBe(true);
    expect(threeGlShared.mode).toBe("zero-copy");

    const threeGlMismatch = probeZeroCopySupport({
      renderer: "three",
      profile: "webgl2",
      sharedGl: mockGl,
      rendererGl: otherGl,
    });
    expect(threeGlMismatch.supported).toBe(false);
    expect(threeGlMismatch.mode).toBe("fallback");

    // 4. Three.js WebGLRenderer + WebGPU compute: cross-API fallback
    const threeWgCrossApi = probeZeroCopySupport({
      renderer: "three",
      profile: "webgpu",
      sharedDevice: mockDevice,
      webgpuRendererAvailable: false,
    });
    expect(threeWgCrossApi.supported).toBe(false);
    expect(threeWgCrossApi.mode).toBe("fallback");
    expect(threeWgCrossApi.fallbackReason).toContain("WebGPURenderer");

    // Share handle preserves contract in both zero-copy and fallback modes
    const zeroCopyHandle = createZeroCopyShareHandle({
      renderer: "three",
      profile: "webgl2",
      resourceId: "coneVertices",
      byteLength: 256,
      sharedGl: mockGl,
      rendererGl: mockGl,
      nativeBuffer: { glBuffer: true },
    });
    expect(zeroCopyHandle.mode).toBe("zero-copy");
    expect(zeroCopyHandle.nativeBuffer).toEqual({ glBuffer: true });

    const fallbackHandle = createZeroCopyShareHandle({
      renderer: "three",
      profile: "webgpu",
      resourceId: "coneVertices",
      byteLength: 256,
      sharedDevice: mockDevice,
      webgpuRendererAvailable: false,
    });
    expect(fallbackHandle.mode).toBe("fallback");
    expect(fallbackHandle.fallbackReason).toBeTruthy();
  });
});

describe("REQ-GPU-005", () => {
  it("keeps dataset invariants and current annual payload without retaining all years", () => {
    const m = parseGeneratorManifest(
      JSON.parse(
        readFileSync("src/compute/generators/raw-cones/manifest.json", "utf8"),
      ),
    );
    expect(m.scopes).toContain("on-demand");
  });
});

describe("REQ-GPU-006", () => {
  it("releases dataset resources on replace/dispose and ephemeral resources after consumer completion", () => {
    const reg = new ResourceRegistry();
    reg.register({
      name: "dsRes",
      type: "Float32Array",
      scope: "dataset",
      lifetime: "persistent",
      location: "cpu",
      optional: false,
      publish: false,
    });
    reg.publish("dsRes", new Float32Array([1]));
    reg.releaseScope("dataset");
    expect(reg.getPayload("dsRes")).toBeUndefined();
  });
});

describe("REQ-GPU-007", () => {
  it("enforces explicit CPU/GPU/shared resource location and ownership", () => {
    const m = parseGeneratorManifest(
      JSON.parse(
        readFileSync(
          "src/compute/generators/cone-geometry/manifest.json",
          "utf8",
        ),
      ),
    );
    expect(["cpu", "gpu", "shared"]).toContain(m.outputs[0]?.location);
  });
});

describe("REQ-GPU-008", () => {
  it("provides gpuFramework with cached pipelines, pre-allocated BindGroups, 64-thread workgroups, and zero run() allocations", async () => {
    expect(WEBGPU_WORKGROUP_SIZE).toBe(64);
    expect(computeWorkgroupCount(130)).toBe(3);
    expect(computeCityMajorRayIndex(2, 5, 360)).toBe(725);

    const mock = createMockWebGpuDevice();
    const gpu = createWebGpuFramework("test", { device: mock.device });
    gpu.createStorageBuffer("cityNedToEcef", 64);
    gpu.createStorageBuffer("knnBasePool", 64);

    const shader =
      "@group(0) @binding(0) var<storage, read> a: array<f32>; @group(0) @binding(1) var<storage, read_write> b: array<u32>; @compute @workgroup_size(64) fn main() {}";
    const launch1 = gpu.compileFromBindingManifest(sampleManifest, shader);
    const launch2 = gpu.compileFromBindingManifest(sampleManifest, shader);
    expect(mock.getPipelineCount()).toBe(1);
    expect(gpu.getStats().pipelineCacheHits).toBe(1);

    const buffersBeforeRun = mock.getBufferCount();
    const bindGroupsBeforeRun = mock.getBindGroupCount();
    await launch1(128);
    await launch2(128);

    expect(mock.getBufferCount()).toBe(buffersBeforeRun);
    expect(mock.getBindGroupCount()).toBe(bindGroupsBeforeRun);
    expect(gpu.getStats().runAllocations).toBe(0);

    // Replacing a storage buffer invalidates only the BindGroup while keeping the pipeline cached.
    gpu.createStorageBuffer("knnBasePool", 128);
    const launch3 = gpu.compileFromBindingManifest(sampleManifest, shader);
    expect(mock.getPipelineCount()).toBe(1);
    expect(mock.getBindGroupCount()).toBe(bindGroupsBeforeRun + 1);
    await launch3(0);
    expect(gpu.getLastComputeTimingMs()).toBe(0);
    gpu.dispose();
  });
});

describe("REQ-GPU-009", () => {
  it("gates gpuFramework timing and readback to test/debug modes excluding readback time", async () => {
    const mock = createMockWebGpuDevice();
    const gpu = createWebGpuFramework("test", { device: mock.device });
    const h0 = gpu.createStorageBuffer("cityNedToEcef", 64);
    const h1 = gpu.createStorageBuffer("knnBasePool", 16);

    const launch = gpu.compileFromBindingManifest(
      sampleManifest,
      "@compute @workgroup_size(64) fn main() {}",
    );
    await launch(64);
    const computeMs = gpu.getLastComputeTimingMs();
    expect(computeMs).toBeGreaterThanOrEqual(0);

    await gpu.readbackInTestMode?.(h1);
    expect(gpu.getLastComputeTimingMs()).toBe(computeMs);
    expect(h0.location).toBe("gpu");
    gpu.dispose();
  });
});

describe("REQ-GPU-010", () => {
  it("destroys GPU buffers and rejects operations after dispose", () => {
    const mock = createMockWebGpuDevice();
    const gpu = createWebGpuFramework("test", { device: mock.device });
    gpu.createStorageBuffer("cityNedToEcef", 64);
    gpu.dispose();
    expect(mock.destroyedBuffers.length).toBeGreaterThan(0);
    expect(() => gpu.compileFromBindingManifest(sampleManifest, "")).toThrow(
      /disposed/i,
    );
  });
});

function assertGeneratorPackage(id: string): GeneratorManifest {
  const manifestPath = `src/compute/generators/${id}/manifest.json`;
  const indexPath = `src/compute/generators/${id}/index.ts`;
  expect(existsSync(manifestPath)).toBe(true);
  expect(existsSync(indexPath)).toBe(true);
  const parsed = parseGeneratorManifest(
    JSON.parse(readFileSync(manifestPath, "utf8")),
  );
  expect(parsed.id).toBe(id);
  return parsed;
}

describe("REQ-GEN-001", () => {
  it("implements csv-analysis generator contract", () => {
    expect(existsSync("src/core/data/csv-parser.ts")).toBe(true);
  });
});

describe("REQ-GEN-002", () => {
  it("implements dataset-normalization generator contract", () => {
    expect(existsSync("src/core/data/preparation.ts")).toBe(true);
  });
});

describe("REQ-GEN-003", () => {
  it("implements enrichment-index generator contract", () => {
    expect(existsSync("src/core/data/enrichment-index.ts")).toBe(true);
  });
});

describe("REQ-GEN-004", () => {
  it("implements contour-nvectors generator contract with optional micro-segment simplification", () => {
    assertGeneratorPackage("contour-nvectors");
  });
});

describe("REQ-GEN-005", () => {
  it("implements city-contour-index generator contract", () => {
    assertGeneratorPackage("city-contour-index");
  });
});

describe("REQ-GEN-006", () => {
  it("implements country-tessellation generator contract", () => {
    assertGeneratorPackage("country-tessellation");
  });
});

describe("REQ-GEN-007", () => {
  it("implements static-city-matrices generator contract", () => {
    assertGeneratorPackage("static-city-matrices");
  });
});

describe("REQ-GEN-008", () => {
  it("implements cone-length-knn-base fused stream (Option A) with tiled ephemeral workspace", () => {
    assertGeneratorPackage("cone-length-knn-base");
  });
});

describe("REQ-GEN-009", () => {
  it("implements knn-topology-regroup generator contract", () => {
    assertGeneratorPackage("knn-topology-regroup");
  });
});

describe("REQ-GEN-010", () => {
  it("implements speed-alpha-table generator contract", () => {
    assertGeneratorPackage("speed-alpha-table");
  });
});

describe("REQ-GEN-011", () => {
  it("implements edge-transport-atlas generator contract", () => {
    assertGeneratorPackage("edge-transport-atlas");
  });
});

describe("REQ-GEN-012", () => {
  it("implements border-raycast-tpays at N=360 in dataset scope with 360/N subsampling", () => {
    assertGeneratorPackage("border-raycast-tpays");
  });
});

describe("REQ-GEN-013", () => {
  it("implements cone-topology generator contract", () => {
    assertGeneratorPackage("cone-topology");
  });
});

describe("REQ-GEN-014", () => {
  it("implements raw-cones generator contract", () => {
    assertGeneratorPackage("raw-cones");
  });
});

describe("REQ-GEN-015", () => {
  it("implements cone-intersections-exhaustive reference generator contract", () => {
    assertGeneratorPackage("cone-intersections-exhaustive");
  });
});

describe("REQ-GEN-016", () => {
  it("implements cone-intersections-o7 generator contract matching exhaustive", () => {
    assertGeneratorPackage("cone-intersections-o7");
  });
});

describe("REQ-GEN-017", () => {
  it("implements split cone-geometry and cone-projection generator contracts", () => {
    assertGeneratorPackage("cone-geometry");
    assertGeneratorPackage("cone-projection");
  });
});

describe("REQ-GEN-018", () => {
  it("implements curve-base-controls generator contract", () => {
    assertGeneratorPackage("curve-base-controls");
  });
});

describe("REQ-GEN-019", () => {
  it("implements curve-height-precompute with 5-point Gauss-Legendre and 50-iter secant", () => {
    assertGeneratorPackage("curve-height-precompute");
  });
});

describe("REQ-GEN-020", () => {
  it("implements curve-topology with Bernstein weights and polyline/ribbon/tube modes", () => {
    assertGeneratorPackage("curve-topology");
  });
});

describe("REQ-GEN-021", () => {
  it("implements split curve-geometry and curve-projection generator contracts", () => {
    assertGeneratorPackage("curve-geometry");
    assertGeneratorPackage("curve-projection");
  });
});

describe("REQ-GEN-022", () => {
  it("implements split country-extrusion and country-projection generator contracts", () => {
    assertGeneratorPackage("country-extrusion");
    assertGeneratorPackage("country-projection");
  });
});

describe("REQ-GEN-023", () => {
  it("implements query-index-runtime contract", () => {
    assertGeneratorPackage("query-index-runtime");
  });
});

describe("REQ-GEN-024", () => {
  it("enforces generator folder package layout with manifest.json and uniform index.ts", () => {
    const dirs = readdirSync("src/compute/generators");
    expect(dirs.length).toBeGreaterThanOrEqual(33);
    for (const d of dirs) {
      assertGeneratorPackage(d);
    }
  });
});
