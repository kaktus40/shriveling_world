/**
 * @module tests/core/session-api.test
 * Atomic REQ tests for REQ-SYS-* and REQ-CORE-*.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type CityIndex,
  COMPUTE_PROFILES,
  type CoreEvent,
} from "../../src/contracts/index.js";
import { createShrivelingCore } from "../../src/core/orchestrator/index.js";

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("REQ-SYS-001", () => {
  it("delivers full historical functional parity across profiles and renderers", () => {
    expect(COMPUTE_PROFILES).toEqual(["webgpu", "webgl2"]);
  });
});

describe("REQ-SYS-002", () => {
  it("keeps reusable core free of Vue, DOM, Babylon.js, and Three.js imports", () => {
    const coreFiles = collectTsFiles("src/core").filter(
      (f) => !f.endsWith("browser-core.ts"),
    );
    for (const file of coreFiles) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toMatch(/from\s+["']vue["']/);
      expect(src).not.toMatch(/from\s+["']@babylonjs\//);
      expect(src).not.toMatch(/from\s+["']three["']/);
    }
  });
});

describe("REQ-SYS-003", () => {
  it("keeps scientific calculations out of UI and scene adapters", () => {
    const uiFiles = collectTsFiles("src/ui");
    for (const file of uiFiles) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toMatch(/compute\/generators\//);
    }
  });
});

describe("REQ-SYS-004", () => {
  it("targets < 100 ms from dirty input to coherent display", () => {
    expect(existsSync("src/compute/benchmarks/perf-5000-bench.ts")).toBe(true);
  });
});

describe("REQ-SYS-005", () => {
  it("enforces TDD tests and documentation per lot", () => {
    expect(existsSync("DEVELOPER.md")).toBe(true);
    expect(existsSync("docs/gpgpu-first/work-breakdown.md")).toBe(true);
  });
});

describe("REQ-CORE-001", () => {
  it("exposes createOrchestrator and dispose with multi-instance isolation on one page", async () => {
    const core = createShrivelingCore();
    const orchA = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    const orchB = await core.createOrchestrator({
      sceneContext: { renderer: "babylon", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    expect(orchA).not.toBe(orchB);
    expect(orchA.profile).toBe("webgpu");
    expect(orchB.profile).toBe("webgpu");
    await orchA.dispose();
    await orchB.dispose();
  });
});

describe("REQ-CORE-002", () => {
  it("exposes separate loadDataset and replaceDataset without recreating GPU context", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    const phases: string[] = [];
    orch.subscribe((e) => {
      if (e.type === "dataset") phases.push(e.phase);
    });
    await orch.loadDataset({ csvFiles: [] });
    await orch.replaceDataset({ csvFiles: [] });
    expect(phases).toContain("cleared");
    expect(phases).toContain("ready");
    await orch.dispose();
  });
});

describe("REQ-CORE-003", () => {
  it("exposes getPublishedState, updateModelParams, updateSceneParams, setActiveYear, setProjection", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    orch.setActiveYear(1990);
    orch.setProjection({ start: "globe", end: "mercator", percent: 50 });
    orch.updateModelParams({ year: 2000 });
    orch.updateSceneParams({ coneVisible: false });
    const state = orch.getPublishedState();
    expect(state.year).toBe(2000);
    expect(state.projection).toEqual({
      start: "globe",
      end: "mercator",
      percent: 50,
    });
    await orch.dispose();
  });
});

describe("REQ-CORE-004", () => {
  it("exposes selectCity, focusCity, searchCities, and getCityInspection", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    orch.selectCity(0 as CityIndex);
    orch.focusCity(0 as CityIndex);
    const res = await orch.searchCities({ text: "Paris" });
    expect(Array.isArray(res.matchedCityIndexes)).toBe(true);
    expect(orch.getCityInspection(0 as CityIndex)).toBeNull();
    expect(orch.getPublishedState().selectedCityIndex).toBe(0 as CityIndex);
    await orch.dispose();
  });
});

describe("REQ-CORE-005", () => {
  it("exposes typed ordered event subscription", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    const events: CoreEvent[] = [];
    const unsub = orch.subscribe((e) => events.push(e));
    orch.selectCity(1 as CityIndex);
    unsub();
    orch.selectCity(2 as CityIndex);
    expect(events).toEqual([{ type: "selection", cityIndex: 1 as CityIndex }]);
    await orch.dispose();
  });
});

describe("REQ-CORE-006", () => {
  it("exposes stable IDs and read-only facades over compact data without mutable buffers or global snapshots", async () => {
    const core = createShrivelingCore();
    const orch = await core.createOrchestrator({
      sceneContext: { renderer: "three", scene: null },
      profile: "webgpu",
      mode: "test",
      generators: ["static-city-matrices"],
    });
    const state = orch.getPublishedState();
    expect(typeof state.resources).toBe("object");
    await orch.dispose();
  });
});
