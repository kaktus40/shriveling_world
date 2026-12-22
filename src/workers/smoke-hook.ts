/**
 * @module src/workers/smoke-hook
 * Test-only browser smoke hook (`VITE_ENABLE_SMOKE_HOOK=true`) wiring the
 * module Worker `dataset.worker.ts` for Playwright E2E verification.
 */

import {
  createBrowserWorkerDatasetClient,
  createDatasetController,
} from "./dataset-client.js";

/**
 * Installs `window.__swDatasetSmoke` for E2E worker transfer verification.
 */
export function installDatasetSmokeHook(): void {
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
