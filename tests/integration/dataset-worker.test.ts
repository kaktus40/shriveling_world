/**
 * @module tests/integration/dataset-worker.test
 * RED/GREEN tests for the two-phase dataset worker handler (`validate` -> `prepare`),
 * progress events, Transferable buffer collection, and raw CSV release.
 */

import { describe, expect, it, vi } from "vitest";
import { createDatasetWorkerHandler } from "../../src/workers/dataset-worker.js";

function makeValidSource() {
  return {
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
  };
}

describe("REQ-DATA-008 & REQ-DATA-011: dataset worker two-phase protocol", () => {
  it("runs validate then prepare, emits phase progress, and returns Transferable buffers", async () => {
    const phases: string[] = [];
    const postMessage = vi.fn((msg: { type: string; phase?: string }) => {
      if (msg.type === "progress" && msg.phase) {
        phases.push(msg.phase);
      }
    });

    const handler = createDatasetWorkerHandler({ postMessage });
    const valRes = await handler.handleMessage({
      id: 1,
      type: "validate",
      source: makeValidSource(),
    });
    expect(valRes.type).toBe("validated");

    const prepRes = await handler.handleMessage({
      id: 2,
      type: "prepare",
      retainRawCsvForDebug: false,
    });
    expect(prepRes.type).toBe("prepared");
    if (prepRes.type === "prepared") {
      expect(Array.from(prepRes.prepared.cityCodes)).toEqual([10, 20]);
      expect(prepRes.prepared.retainedRawCsvBytes).toBe(0);
      expect(prepRes.transferables.length).toBeGreaterThan(0);
    }
    expect(phases).toEqual([
      "classify",
      "parse",
      "validate",
      "prepare",
      "enrichment",
    ]);
  });

  it("releases pending validated state on discard", async () => {
    const handler = createDatasetWorkerHandler({ postMessage: vi.fn() });
    await handler.handleMessage({
      id: 1,
      type: "validate",
      source: makeValidSource(),
    });
    await handler.handleMessage({ id: 2, type: "discard" });

    const prepAfterDiscard = await handler.handleMessage({
      id: 3,
      type: "prepare",
    });
    expect(prepAfterDiscard.type).toBe("error");
  });

  it("releases pending validated state after inactivity timeout", async () => {
    const handler = createDatasetWorkerHandler({
      postMessage: vi.fn(),
      pendingTimeoutMs: 20,
    });
    await handler.handleMessage({
      id: 1,
      type: "validate",
      source: makeValidSource(),
    });
    await new Promise((r) => setTimeout(r, 40));

    const prepAfterTimeout = await handler.handleMessage({
      id: 2,
      type: "prepare",
    });
    expect(prepAfterTimeout.type).toBe("error");
  });
});
