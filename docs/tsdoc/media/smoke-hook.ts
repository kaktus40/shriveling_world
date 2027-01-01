/**
 * @module src/workers/smoke-hook
 * Test-only browser smoke hook (`VITE_ENABLE_SMOKE_HOOK=true`) registering
 * modular Playwright E2E smoke and benchmark hooks.
 */

import { installConeParitySmoke } from "./smoke/smoke-cone-parity.js";
import { installCountryAndKnnSmoke } from "./smoke/smoke-country-knn.js";
import { installCurveAndExhaustiveSmoke } from "./smoke/smoke-curve-exhaustive.js";
import { installParity20Smoke } from "./smoke/smoke-parity20.js";
import { installPerf5000Smoke } from "./smoke/smoke-perf-5000.js";
import { installRuntimeSmoke } from "./smoke/smoke-runtime.js";
import { installTpaysSmoke } from "./smoke/smoke-tpays.js";

/** Installs all browser E2E smoke & benchmark hooks on `window`. */
export function installDatasetSmokeHook(): void {
  installCurveAndExhaustiveSmoke();
  installCountryAndKnnSmoke();
  installTpaysSmoke();
  installRuntimeSmoke();
  installPerf5000Smoke();
  installConeParitySmoke();
  installParity20Smoke();

  const benchPort = new URLSearchParams(window.location.search).get(
    "benchPort",
  );
  if (benchPort) {
    void (async () => {
      const w = window as unknown as {
        __swConeParityBenchSmoke: () => Promise<unknown>;
        __swParity20Smoke: () => Promise<unknown>;
        __swPerf5000Smoke: () => Promise<unknown>;
      };
      const b3 = await w.__swConeParityBenchSmoke();
      const b1 = await w.__swParity20Smoke();
      const b2 = await w.__swPerf5000Smoke();
      await fetch(`http://127.0.0.1:${benchPort}/bench-result`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({
          userAgent: navigator.userAgent,
          timestamp: new Date().toISOString(),
          b3ConeParityBench: b3,
          b1Parity20: b1,
          b2Perf5000: b2,
        }),
      });
    })();
  }
}
