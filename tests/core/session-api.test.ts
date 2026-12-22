/**
 * @module tests/core/session-api.test
 * Atomic REQ placeholders for REQ-SYS-* and REQ-CORE-*.
 */

import { describe, it } from "vitest";

describe("REQ-SYS-001", () => {
  it.todo(
    "delivers full historical functional parity across profiles and renderers",
  );
});

describe("REQ-SYS-002", () => {
  it.todo(
    "keeps reusable core free of Vue, DOM, Babylon.js, and Three.js imports",
  );
});

describe("REQ-SYS-003", () => {
  it.todo("keeps scientific calculations out of UI and scene adapters");
});

describe("REQ-SYS-004", () => {
  it.todo("targets < 100 ms from dirty input to coherent display");
});

describe("REQ-SYS-005", () => {
  it.todo("enforces TDD tests and documentation per lot");
});

describe("REQ-CORE-001", () => {
  it.todo(
    "exposes createOrchestrator and dispose with multi-instance isolation on one page",
  );
});

describe("REQ-CORE-002", () => {
  it.todo(
    "exposes separate loadDataset and replaceDataset without recreating GPU context",
  );
});

describe("REQ-CORE-003", () => {
  it.todo(
    "exposes getPublishedState, updateModelParams, updateSceneParams, setActiveYear, setProjection",
  );
});

describe("REQ-CORE-004", () => {
  it.todo("exposes selectCity, focusCity, searchCities, and getCityInspection");
});

describe("REQ-CORE-005", () => {
  it.todo("exposes typed ordered event subscription");
});

describe("REQ-CORE-006", () => {
  it.todo(
    "exposes stable IDs and read-only facades over compact data without mutable buffers or global snapshots",
  );
});
