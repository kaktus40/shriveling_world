/**
 * L7 E2E test for dataset loading through the browser worker boundary.
 * Uses the test-only smoke hook enabled by `VITE_ENABLE_SMOKE_HOOK=true` to
 * load the real 19-city bundle, check replacement failure keeps the previous
 * dataset, and check a later valid load replaces it cleanly.
 */
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

interface SmokeDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly value: string;
  readonly message: string;
}

interface SmokePublished {
  readonly cityCount: number;
  readonly firstCityCode: number;
  readonly modeCount: number;
  readonly edgeCount: number;
  readonly lastYear: number;
  readonly enrichmentTableCount: number;
}

interface SmokeResult {
  readonly ok: boolean;
  readonly state: string;
  readonly phases: readonly string[];
  readonly published: SmokePublished | null;
  readonly error?: {
    readonly code: string;
    readonly message: string;
    readonly diagnostics: readonly SmokeDiagnostic[];
  };
}

interface SmokeHook {
  load(files: readonly { name: string; text: string }[]): Promise<SmokeResult>;
  reset(): void;
}

function read19Bundle() {
  const dir = "datasets/19";
  return [
    "cities_v02.csv",
    "transport_modes_v01.csv",
    "transport_mode_speed_v01.csv",
    "transport_network_v01.csv",
    "population_v01.csv",
  ].map((name) => ({
    name,
    text: readFileSync(`${dir}/${name}`, "utf8") as string,
  }));
}

test("dataset load keeps previous dataset on validation failure and swaps cleanly after valid reload", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() =>
    Boolean(
      (window as unknown as { __SHRIVELING_SMOKE__?: SmokeHook })
        .__SHRIVELING_SMOKE__,
    ),
  );

  const validFiles = read19Bundle();
  const first = await page.evaluate(
    async (files) =>
      (
        window as unknown as { __SHRIVELING_SMOKE__: SmokeHook }
      ).__SHRIVELING_SMOKE__.load(files),
    validFiles,
  );
  expect(first.ok).toBe(true);
  expect(first.state).toBe("ready");
  expect(first.published?.cityCount).toBeGreaterThan(0);
  expect(first.published?.firstCityCode).toBeGreaterThan(0);
  expect(first.published?.lastYear).toBe(2020);
  expect(first.published?.enrichmentTableCount).toBe(1);
  expect(first.phases).toEqual([
    "classify",
    "parse",
    "validate",
    "prepare",
    "enrichment",
  ]);

  const invalidFiles = validFiles.map((file) =>
    file.name.startsWith("cities")
      ? {
          name: file.name,
          text: "cityCode,cityName,latitude\n19031,Brive,45.14\n",
        }
      : file,
  );
  const failed = await page.evaluate(
    async (files) =>
      (
        window as unknown as { __SHRIVELING_SMOKE__: SmokeHook }
      ).__SHRIVELING_SMOKE__.load(files),
    invalidFiles,
  );
  expect(failed.ok).toBe(false);
  expect(failed.state).toBe("error");
  expect(failed.error?.code).toBe("DATASET_INVALID");
  expect(failed.error?.diagnostics[0]?.file).toBe("cities_v02.csv");
  expect(failed.error?.diagnostics[0]?.line).toBeGreaterThan(0);
  expect(failed.error?.diagnostics[0]?.column).toBeGreaterThan(0);
  expect(failed.published).toEqual(first.published);

  const retry = await page.evaluate(
    async (files) =>
      (
        window as unknown as { __SHRIVELING_SMOKE__: SmokeHook }
      ).__SHRIVELING_SMOKE__.load(files),
    validFiles,
  );
  expect(retry.ok).toBe(true);
  expect(retry.state).toBe("ready");
  expect(retry.published).toEqual(first.published);
});
