/**
 * @module tests/generators/catalog.test
 * RED/GREEN integration tests verifying generator folders in `src/compute/generators/`
 * discover cleanly via `ShrivelingCore`, validate against `generatorManifestSchema`,
 * and execute in DAG order.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";

describe("REQ-GEN-004..006 & REQ-GEN-024: generator folder catalog & DAG", () => {
  it("discovers, validates, and initializes L8-GEO generator folders in DAG order", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: [
        "country-tessellation",
        "city-contour-index",
        "contour-nvectors",
      ],
    });

    expect(orch.profile).toBe("webgpu");
    await orch.dispose();
  });

  it("discovers, validates, and initializes L9-STATIC-CITY generator folders in DAG order", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createComputePipeline: () => ({
        getBindGroupLayout: () => ({}),
      }),
      createBindGroup: () => ({}),
    } as unknown as GPUDevice;
    const core = createShrivelingCore({ webgpuDevice: mockDevice });
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: ["cone-length-knn-base", "static-city-matrices"],
    });

    expect(orch.profile).toBe("webgpu");
    await orch.dispose();
  });

  it("discovers, validates, and initializes L10-ANNUAL-TABLES generator folders in DAG order", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline: () => ({
        getBindGroupLayout: () => ({}),
      }),
      createBindGroup: () => ({}),
    } as unknown as GPUDevice;
    const core = createShrivelingCore({ webgpuDevice: mockDevice });
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: [
        "border-raycast-tpays",
        "edge-transport-atlas",
        "static-city-matrices",
        "city-contour-index",
        "contour-nvectors",
      ],
    });

    expect(orch.profile).toBe("webgpu");
    await orch.dispose();

    const speedOrch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: ["speed-alpha-table"],
    });
    expect(speedOrch.profile).toBe("webgpu");
    await speedOrch.dispose();
  });

  it("discovers, validates, and initializes L11-CONE-BASE generator folders in DAG order", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline: () => ({
        getBindGroupLayout: () => ({}),
      }),
      createBindGroup: () => ({}),
    } as unknown as GPUDevice;
    const core = createShrivelingCore({ webgpuDevice: mockDevice });
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: [
        "cone-projection",
        "cone-geometry",
        "raw-cones",
        "knn-topology-regroup",
        "cone-length-knn-base",
        "edge-transport-atlas",
        "speed-alpha-table",
        "border-raycast-tpays",
        "static-city-matrices",
        "city-contour-index",
        "contour-nvectors",
      ],
    });

    expect(orch.profile).toBe("webgpu");
    await orch.dispose();

    const topoOrch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: ["cone-topology"],
    });
    expect(topoOrch.profile).toBe("webgpu");
    await topoOrch.dispose();
  });

  it("discovers, validates, and initializes cone-intersections-exhaustive in DAG order", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline: () => ({
        getBindGroupLayout: () => ({}),
      }),
      createBindGroup: () => ({}),
    } as unknown as GPUDevice;
    const core = createShrivelingCore({ webgpuDevice: mockDevice });
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: [
        "cone-intersections-exhaustive",
        "raw-cones",
        "knn-topology-regroup",
        "cone-length-knn-base",
        "edge-transport-atlas",
        "speed-alpha-table",
        "static-city-matrices",
      ],
    });
    expect(orch.profile).toBe("webgpu");
    await orch.dispose();
  });

  it("discovers, validates, and initializes cone-intersections-o7 in DAG order", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline: () => ({
        getBindGroupLayout: () => ({}),
      }),
      createBindGroup: () => ({}),
    } as unknown as GPUDevice;
    const core = createShrivelingCore({ webgpuDevice: mockDevice });
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: [
        "cone-intersections-o7",
        "raw-cones",
        "knn-topology-regroup",
        "cone-length-knn-base",
        "edge-transport-atlas",
        "speed-alpha-table",
        "static-city-matrices",
      ],
    });
    expect(orch.profile).toBe("webgpu");
    await orch.dispose();
  });

  it("discovers, validates, and initializes L15-CURVES generator folders in DAG order", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline: () => ({
        getBindGroupLayout: () => ({}),
      }),
      createBindGroup: () => ({}),
    } as unknown as GPUDevice;
    const core = createShrivelingCore({ webgpuDevice: mockDevice });
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: [
        "curve-projection",
        "curve-geometry",
        "curve-topology",
        "curve-height-precompute",
        "curve-base-controls",
        "edge-transport-atlas",
        "speed-alpha-table",
        "static-city-matrices",
      ],
    });
    expect(orch.profile).toBe("webgpu");
    await orch.dispose();
  });

  it("discovers, validates, and initializes L16-COUNTRIES generator folders in DAG order", async () => {
    const mockDevice = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline: () => ({
        getBindGroupLayout: () => ({}),
      }),
      createBindGroup: () => ({}),
    } as unknown as GPUDevice;
    const core = createShrivelingCore({ webgpuDevice: mockDevice });
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: {} },
      profile: "webgpu",
      mode: "test",
      generators: [
        "country-projection",
        "country-extrusion",
        "country-tessellation",
        "contour-nvectors",
      ],
    });
    expect(orch.profile).toBe("webgpu");
    await orch.dispose();
  });

  it("discovers, validates, and initializes query-index-runtime", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: {} },
      profile: "webgl2",
      mode: "test",
      generators: ["query-index-runtime"],
    });
    expect(orch.profile).toBe("webgl2");
    await orch.dispose();
  });

  it("discovers, validates, and initializes terrestrial-arcs with static-city-matrices", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: {} },
      profile: "webgl2",
      mode: "test",
      generators: [
        "static-city-matrices",
        "terrestrial-arcs",
        "cone-seam-stitch",
        "terrestrial-corridor-surface",
      ],
    });
    expect(orch.profile).toBe("webgl2");
    await orch.dispose();
  });

  it("requires every generator manifest to declare a Markdown documentation file with an SVG diagram", () => {
    const genRoot = resolve(process.cwd(), "src/compute/generators");
    const ids = readdirSync(genRoot);
    expect(ids.length).toBeGreaterThanOrEqual(33);
    for (const id of ids) {
      const manifest = JSON.parse(
        readFileSync(resolve(genRoot, id, "manifest.json"), "utf8"),
      ) as { documentation?: string };
      expect(manifest.documentation).toBeTruthy();
      const docPath = resolve(genRoot, id, manifest.documentation ?? "");
      expect(existsSync(docPath)).toBe(true);
      const md = readFileSync(docPath, "utf8");
      expect(md).toContain("<svg");
      expect(md).toContain("## Objective");
    }
  });
});
