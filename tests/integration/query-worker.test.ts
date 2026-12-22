/**
 * @module tests/integration/query-worker.test
 * Integration tests for `L22-QUERY` (`REQ-GEN-023`, `REQ-ORCH-006`, `REQ-UI-007`):
 * `query-index-runtime`, 250 ms debounce, deterministic filtering, inspection,
 * and stale-result suppression (latest request wins).
 */

import { describe, expect, it, vi } from "vitest";
import { buildQueryIndexRuntime } from "../../src/compute/generators/query-index-runtime/generator.js";
import { createQueryController } from "../../src/workers/query-client.js";
import { createQueryWorkerHandler } from "../../src/workers/query-worker.js";

function createSamplePrepared() {
  return {
    cityCodes: new Int32Array([10, 20, 30]),
    cityNames: ["Paris", "Lyon", "Berlin"],
    countryCodes: ["FR", "FR", "DE"],
    edgeCount: 2,
    edgeSrcIndexes: new Uint32Array([0, 1]),
    edgeDstIndexes: new Uint32Array([1, 2]),
    edgeYearBegin: new Int32Array([1960, 1980]),
    edgeYearEnd: new Int32Array([2020, 2020]),
    enrichmentIndex: {
      tables: [
        {
          fileName: "pop.csv",
          headers: ["cityCode", "year", "pop"],
          hasYearColumn: true,
          cityOffsets: new Uint32Array([0, 1, 1]),
          cityCounts: new Uint32Array([1, 0, 1]),
          rows: [
            ["10", "2000", "2200000"],
            ["30", "2000", "3400000"],
          ],
        },
      ],
    },
  };
}

describe("REQ-GEN-023, REQ-ORCH-006, REQ-UI-007: L22-QUERY", () => {
  it("builds deterministic queryIndex and inspection views", () => {
    const runtime = buildQueryIndexRuntime(createSamplePrepared());
    const fr = runtime.search({ countryCode: "FR", year: 1970 });
    expect(fr.map((r) => r.cityCode)).toEqual([10, 20]);

    const berlin = runtime.search({ text: "ber", year: 2000 });
    expect(berlin.length).toBe(1);
    expect(berlin[0].cityCode).toBe(30);
    expect(berlin[0].activeEdgeCount).toBe(1);

    const inspection = runtime.inspectCity(10, 2000);
    expect(inspection?.cityName).toBe("Paris");
    expect(inspection?.activeEdgeCount).toBe(1);
    expect(inspection?.enrichmentTables[0].rows).toEqual([
      ["10", "2000", "2200000"],
    ]);
  });

  it("debounces queries at 250 ms and suppresses stale out-of-order responses", async () => {
    vi.useFakeTimers();
    const handler = createQueryWorkerHandler();
    handler.handleMessage({
      type: "index",
      payload: createSamplePrepared(),
    });

    const published: number[][] = [];
    const pendingResolvers: Array<(res: unknown) => void> = [];

    const controller = createQueryController({
      debounceMs: 250,
      transport: {
        postQuery(req) {
          return new Promise((resolve) => {
            pendingResolvers.push(() => {
              resolve(handler.handleMessage(req));
            });
          });
        },
      },
      onResults(results) {
        published.push(results.map((r) => r.cityCode));
      },
    });

    // Rapid typing within 250 ms: only latest ("ber") should dispatch
    controller.search({ text: "pa", year: 2000 });
    vi.advanceTimersByTime(100);
    controller.search({ text: "ber", year: 2000 });
    vi.advanceTimersByTime(249);
    expect(pendingResolvers.length).toBe(0);

    vi.advanceTimersByTime(1);
    expect(pendingResolvers.length).toBe(1);

    // Issue a second query before the first resolves, then resolve out of order
    controller.search({ text: "ly", year: 2000 });
    vi.advanceTimersByTime(250);
    expect(pendingResolvers.length).toBe(2);

    // Resolve newer request (#2: Lyon=20) first, then stale request (#1: Berlin=30)
    pendingResolvers[1](undefined);
    await Promise.resolve();
    await Promise.resolve();
    pendingResolvers[0](undefined);
    await Promise.resolve();
    await Promise.resolve();

    expect(published).toEqual([[20]]);
    controller.dispose();
    vi.useRealTimers();
  });
});
