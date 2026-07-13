import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
const jsonPath = resolve(reportRoot, 'phase2-synthetic-cone-benchmark.latest.json');
const mdPath = resolve(reportRoot, 'phase2-synthetic-cone-benchmark.latest.md');
const htmlPath = resolve(reportRoot, 'phase2-synthetic-cone-benchmark.latest.html');
const syntheticDatasetRoot = resolve(process.cwd(), 'benchmark', 'synthetic-dataset');

const BENCHMARK_DATASET_KEY = 'synthetic-5000';
const BENCHMARK_CITIES = 5_000;
const BENCHMARK_AZIMUTH_SAMPLE_COUNT = 360;
const BENCHMARK_ANGULAR_PRECISION_DEG = 1;
const BENCHMARK_NEIGHBOR_LIMIT = 100;
const BENCHMARK_CONE_LENGTH_METERS = 4_000_000;
const BENCHMARK_SHAPE = 'complex';
const BENCHMARK_RESTRICTION_MODE = 'country-and-cones';
const BENCHMARK_ATTENUATION_RADIANS = 0.2617993878;
const BENCHMARK_YEARS = [2000, 2004, 2008, 2012, 2016];
const BENCHMARK_CONE_LENGTHS = [1_000_000, 3_000_000, 6_000_000] as const;

type BenchmarkMode = 'heuristic' | 'exhaustive';

interface BenchmarkStep {
  readonly name: string;
  readonly durationMs: number;
}

interface Phase2BenchmarkRun {
  readonly mode: BenchmarkMode;
  readonly profileLabel: string;
  readonly year: number;
  readonly coneLengthMeters: number;
  readonly stabilityLimit: number;
  readonly cityCount: number;
  readonly edgeCount: number;
  readonly azimuthSampleCount: number;
  readonly vertexCount: number;
  readonly steps: readonly BenchmarkStep[];
  readonly totalDurationMs: number;
}

interface Phase2BenchmarkReport {
  readonly datasetKey: string;
  readonly cityCount: number;
  readonly edgeCount: number;
  readonly yearCount: number;
  readonly years: readonly number[];
  readonly angularPrecisionDeg: number;
  readonly azimuthSampleCount: number;
  readonly neighborLimit: number;
  readonly coneLengths: readonly number[];
  readonly shape: string;
  readonly restrictionMode: string;
  readonly attenuationRadians: number;
  readonly runs: readonly Phase2BenchmarkRun[];
  readonly generatedAtIso: string;
}

function readSyntheticDatasetFiles(): { name: string; text: string }[] {
  return [
    'cities.csv',
    'transport_modes.csv',
    'transport_mode_speed.csv',
    'transport_network.csv',
    'population.csv',
    'countries.geojson',
  ].map((name) => ({
    name,
    text: readFileSync(resolve(syntheticDatasetRoot, name), 'utf8'),
  }));
}

function formatDuration(value: number): string {
  return `${value.toLocaleString('en-US')} ms`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function aggregateRuns(runs: readonly Phase2BenchmarkRun[]): Map<BenchmarkMode, Phase2BenchmarkRun[]> {
  const groups = new Map<BenchmarkMode, Phase2BenchmarkRun[]>();
  for (const run of runs) {
    const bucket = groups.get(run.mode) ?? [];
    bucket.push(run);
    groups.set(run.mode, bucket);
  }
  return groups;
}

function treatmentLabel(mode: BenchmarkMode, stabilityLimit: number): string {
  return `${mode} SL${stabilityLimit}`;
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function variance(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const mean = average(values);
  return average(values.map((value) => (value - mean) ** 2));
}

function stdDev(values: readonly number[]): number {
  return Math.sqrt(variance(values));
}

function formatStatCell(values: readonly number[]): string {
  if (values.length === 0) return 'n/a';
  const mean = average(values);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const deviation = stdDev(values);
  return `${mean.toFixed(1)} ± ${deviation.toFixed(1)} ms [${min}..${max}]`;
}

function groupRunsByConeLengthAndMode(runs: readonly Phase2BenchmarkRun[]): Map<number, Map<BenchmarkMode, Phase2BenchmarkRun[]>> {
  const byConeLength = new Map<number, Map<BenchmarkMode, Phase2BenchmarkRun[]>>();
  for (const run of runs) {
    const lengthBucket = byConeLength.get(run.coneLengthMeters) ?? new Map<BenchmarkMode, Phase2BenchmarkRun[]>();
    const modeBucket = lengthBucket.get(run.mode) ?? [];
    modeBucket.push(run);
    lengthBucket.set(run.mode, modeBucket);
    byConeLength.set(run.coneLengthMeters, lengthBucket);
  }
  return byConeLength;
}

function groupRunsByConeLengthAndTreatment(runs: readonly Phase2BenchmarkRun[]): Map<number, Map<string, Phase2BenchmarkRun[]>> {
  const byConeLength = new Map<number, Map<string, Phase2BenchmarkRun[]>>();
  for (const run of runs) {
    const lengthBucket = byConeLength.get(run.coneLengthMeters) ?? new Map<string, Phase2BenchmarkRun[]>();
    const bucket = lengthBucket.get(run.profileLabel) ?? [];
    bucket.push(run);
    lengthBucket.set(run.profileLabel, bucket);
    byConeLength.set(run.coneLengthMeters, lengthBucket);
  }
  return byConeLength;
}

function buildStepStats(rows: readonly Phase2BenchmarkRun[], stepName: string): number[] {
  return rows
    .map((run) => run.steps.find((step) => step.name === stepName)?.durationMs)
    .filter((value): value is number => typeof value === 'number');
}

function renderMarkdownReport(report: Phase2BenchmarkReport): string {
  const byConeLength = groupRunsByConeLengthAndTreatment(report.runs);
  const profileLabels = [...new Set(report.runs.map((run) => run.profileLabel))];

  const lines: string[] = [];
  lines.push('# Phase 2 Synthetic Cone Benchmark', '');
  lines.push('Measures the total delay from dynamic alpha computation to Babylon-ready cone vertices/UVs on the 5000-city synthetic dataset.', '');
  lines.push(`Dataset: ${report.datasetKey}`, `Cities: ${report.cityCount}`, `Edges: ${report.edgeCount}`, `Years: ${report.years.join(', ')}`, `Cone lengths: ${report.coneLengths.map((value) => `${value / 1000} km`).join(', ')}`, `Profiles: ${profileLabels.join(', ')}`, `Angular precision: ${report.angularPrecisionDeg}° (${report.azimuthSampleCount} rays/city)`, `Neighbor limit: ${report.neighborLimit}`, `Shape: ${report.shape}`, `Restriction mode: ${report.restrictionMode}`, `Attenuation radians: ${report.attenuationRadians}`, '');

  for (const coneLength of report.coneLengths) {
    const bucket = byConeLength.get(coneLength);
    lines.push(`## Cone Length ${coneLength / 1000} km`, '');
    lines.push(`| Step | ${profileLabels.join(' | ')} |`);
    lines.push(`| --- | ${profileLabels.map(() => '---:').join(' | ')} |`);
    for (const stepName of ['alpha-precompute', 'raw-cones', 'intersections', 'final-vertices', 'total'] as const) {
      const cells = profileLabels.map((profileLabel) => {
        const runs = bucket?.get(profileLabel) ?? [];
        const values = stepName === 'total'
          ? runs.map((run) => run.totalDurationMs)
          : buildStepStats(runs, stepName);
        return formatStatCell(values);
      });
      lines.push(`| ${stepName} | ${cells.join(' | ')} |`);
    }
    lines.push('');
  }

  lines.push('', '## Notes', '');
  lines.push(`- Heuristic treatment runs are swept at stabilityLimit=32, 50, and 360.`, `- Exhaustive treatment runs use stabilityLimit=${report.azimuthSampleCount}.`, '- The timing window starts at dynamic alpha computation and ends after final Babylon-ready cone buffers are read back.', '- Dataset loading and static-town setup are excluded from the measured window.', '- Cone length affects raw-cones, intersections, and final-vertices. It is swept explicitly to expose scaling.', '');
  return lines.join('\n');
}

function renderHtmlReport(report: Phase2BenchmarkReport, markdown: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Phase 2 Synthetic Cone Benchmark</title>
  <style>
    :root { color-scheme: dark; font-family: Inter, ui-sans-serif, system-ui, sans-serif; background: #071013; color: #e5efef; }
    body { margin: 0; padding: 24px; }
    main { max-width: 1200px; margin: 0 auto; }
    pre { white-space: pre-wrap; background: rgba(10, 20, 24, 0.85); border: 1px solid rgba(138,168,178,0.2); border-radius: 16px; padding: 20px; overflow: auto; }
    h1 { margin: 0 0 12px; }
    p { color: #9cb3b8; line-height: 1.5; }
  </style>
</head>
<body>
  <main>
    <h1>Phase 2 Synthetic Cone Benchmark</h1>
    <p>Dataset ${escapeHtml(report.datasetKey)} with ${report.cityCount.toLocaleString('en-US')} cities and ${report.edgeCount.toLocaleString('en-US')} edges.</p>
    <pre>${escapeHtml(markdown)}</pre>
  </main>
</body>
</html>`;
}

test.describe.configure({ mode: 'serial' });

test.skip(
  process.env.RUN_PHASE2_SYNTHETIC_BENCHMARK !== '1',
  'Set RUN_PHASE2_SYNTHETIC_BENCHMARK=1 to run the synthetic phase 2 benchmark.',
);

test('benchmarks synthetic phase 2 cone timings', async ({ page }) => {
  test.setTimeout(900_000);

  const syntheticFiles = readSyntheticDatasetFiles();
  const generatedAtIso = new Date().toISOString();

  await page.goto('/app');
  const baseUrl = page.url();

  const report = await page.evaluate(
    async ({ baseUrl, syntheticFiles, generatedAtIso, benchmarkYears, coneLengths }) => {
      const im = (path: string): Promise<any> => import(new URL(path, baseUrl).href);
      const {
        ingestDataset,
        mergeScientificDatasetFiles,
        computeScientificTimeline,
        prepareDataset,
      } = await im('/src/lib/domain/data/index.ts');
      const {
        computeStaticTownPrecomputeCpu,
        computeDynamicTownPrecompute,
        computeRawConePrecomputeCpu,
      } = await im('/src/lib/domain/precompute/index.ts');
      const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
      const { encodeFinalConeRestrictionMode } = await im('/src/lib/compute/shared/final-cone-restriction.ts');
      const { packCityMatricesColumns } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
      const { APP_DEFAULT_PROJECTION_SETTINGS } = await im('/src/lib/application/app/projection.ts');

      const merged = mergeScientificDatasetFiles('synthetic-5000', syntheticFiles as { name: string; text: string }[]);
      const timeline = computeScientificTimeline(merged);
      const yearlyRoadAlphaDegrees = Object.fromEntries(
        timeline.years.map((year) => [year, ((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI]),
      );
      const sourceDataset = {
        datasetKey: 'synthetic-5000',
        cities: merged.cities.map((city) => ({
          code: String(city.cityCode),
          name: city.cityName,
          latitudeDegrees: city.latitude,
          longitudeDegrees: city.longitude,
          yearlyRoadAlphaDegrees,
        })),
        edges: merged.transportNetwork.map((edge) => ({
          originCode: String(edge.cityCodeOri),
          destinationCode: String(edge.cityCodeDes),
        })),
      };
      const preparedDataset = prepareDataset(ingestDataset(sourceDataset));

      const staticTown = computeStaticTownPrecomputeCpu(preparedDataset, {
        sectorCount: 4,
        neighborLimit: 100,
      });
      const annualDynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline);
      const cityMatrices = packCityMatricesColumns(staticTown, preparedDataset.cities.length);
      const compactInvariants = (() => {
        const cityCount = preparedDataset.cities.length;
        const neighborLimit = staticTown.overlapCandidates.length / cityCount;
        const compact = new Float32Array(cityCount * neighborLimit * 2);
        for (let cityA = 0; cityA < cityCount; cityA += 1) {
          const start = cityA * neighborLimit;
          for (let ni = 0; ni < neighborLimit; ni += 1) {
            const cityB = staticTown.overlapCandidates[start + ni];
            if (cityB === 0xffffffff) continue;
            const pairOffset = (cityA * cityCount + cityB) * 4;
            compact[(start + ni) * 2] = staticTown.cityPairInvariants[pairOffset] ?? 0;
            compact[(start + ni) * 2 + 1] = staticTown.cityPairInvariants[pairOffset + 1] ?? 0;
          }
        }
        return compact;
      })();
      const engine = new WebGl2ConeGpuEngine(null, (() => {
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        document.body.appendChild(canvas);
        const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
        if (!gl) {
          throw new Error('WebGL2 context unavailable for phase 2 benchmark');
        }
        return gl;
      })());

      const restrictionMode = encodeFinalConeRestrictionMode('country-and-cones');
      const selectedYears = (benchmarkYears as number[]).filter((year) => preparedDataset.yearValues.includes(year));
      const treatments = [
        { mode: 'heuristic' as const, stabilityLimit: 32 },
        { mode: 'heuristic' as const, stabilityLimit: 50 },
        { mode: 'heuristic' as const, stabilityLimit: 360 },
        { mode: 'exhaustive' as const, stabilityLimit: 360 },
      ];

      const runs: any[] = [];
      for (const coneLengthMeters of (coneLengths as number[])) {
        for (const treatment of treatments) {
          for (const year of selectedYears) {
            const steps: { name: string; durationMs: number }[] = [];

            let startedAt = performance.now();
            const dynamicTown = annualDynamicTown.get(year);
            if (!dynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
            steps.push({ name: 'alpha-precompute', durationMs: Math.round(performance.now() - startedAt) });

            startedAt = performance.now();
            const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
              shape: 'complex',
              azimuthSampleCount: 360,
              coneLengthMeters: coneLengthMeters,
              attenuationRadians: 0.2617993878,
            });
            steps.push({ name: 'raw-cones', durationMs: Math.round(performance.now() - startedAt) });

            startedAt = performance.now();
            await engine.prepareConeIntersections(preparedDataset.cities.length, 360, 100, { stabilityLimit: treatment.stabilityLimit });
            await engine.dispatchConeIntersections(
              cityMatrices,
              rawCones.rawConeRimEcef,
              staticTown.overlapCandidates,
              staticTown.overlapCandidateCounts,
              compactInvariants,
            );
            steps.push({ name: 'intersections', durationMs: Math.round(performance.now() - startedAt) });

            startedAt = performance.now();
            await engine.prepareCombinedRawFinal(preparedDataset.cities.length, 360, coneLengthMeters);
            await engine.dispatchCombinedRawFinal(
              cityMatrices,
              dynamicTown.roadAlpha,
              dynamicTown.citiesDict,
              dynamicTown.cityLinks,
              0.2617993878,
              {
                cityCount: preparedDataset.cities.length,
                azimuthSampleCount: 360,
                restrictionMode,
                projectionStart: 'none',
                projectionEnd: 'none',
                projectionPercent: 100,
                projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
                projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
              },
              null,
              null,
            );
            steps.push({ name: 'final-vertices', durationMs: Math.round(performance.now() - startedAt) });

            runs.push({
              mode: treatment.mode,
              profileLabel: `${treatment.mode} SL${treatment.stabilityLimit}`,
              year,
              coneLengthMeters,
              stabilityLimit: treatment.stabilityLimit,
              cityCount: preparedDataset.cities.length,
              edgeCount: preparedDataset.edges.length,
              azimuthSampleCount: 360,
              vertexCount: preparedDataset.cities.length * 360,
              steps,
              totalDurationMs: steps.reduce((sum, step) => sum + step.durationMs, 0),
            });
          }
        }
      }

      engine.dispose();

      return {
        datasetKey: 'synthetic-5000',
        cityCount: preparedDataset.cities.length,
        edgeCount: preparedDataset.edges.length,
        yearCount: preparedDataset.yearValues.length,
        years: selectedYears,
        angularPrecisionDeg: 1,
        azimuthSampleCount: 360,
        neighborLimit: 100,
        coneLengthMeters: 1_000_000,
        coneLengths: coneLengths as number[],
        shape: 'complex',
        restrictionMode: 'country-and-cones',
        attenuationRadians: 0.2617993878,
        runs,
        generatedAtIso,
      };
    },
    { baseUrl, syntheticFiles, generatedAtIso, benchmarkYears: BENCHMARK_YEARS, coneLengths: [...BENCHMARK_CONE_LENGTHS] },
  ) as Phase2BenchmarkReport;

  mkdirSync(reportRoot, { recursive: true });
  const markdown = renderMarkdownReport(report);
  writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  writeFileSync(mdPath, `${markdown}\n`, 'utf8');
  writeFileSync(htmlPath, `${renderHtmlReport(report, markdown)}\n`, 'utf8');

  expect(report.runs.length).toBeGreaterThan(0);
  expect(report.runs.every((run) => run.cityCount === BENCHMARK_CITIES)).toBe(true);
});
