#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { generateSyntheticDataset } from './generate-synthetic-dataset.mjs';
import { ingestDataset, prepareDataset } from '../src/lib/domain/data/index.ts';
import { computeStaticTownPrecomputeOracle } from '../tests/helpers/static-town-oracle.ts';
import { rebuildStaticTownNeighborSelection } from '../src/lib/domain/precompute/static-town-assembly.ts';

const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');
const REPORT_JSON = resolve(REPORT_ROOT, 'static-town-selection.latest.json');
const REPORT_MD = resolve(REPORT_ROOT, 'static-town-selection.latest.md');

const SCENARIOS = [250, 500, 1250];
const ITERATIONS = 5;
const SECTOR_COUNT = 36;
const NEIGHBOR_LIMIT = 100;

function toPreparedDataset(citiesPerCountry) {
  const dataset = generateSyntheticDataset(citiesPerCountry, 20, 50, 0.4, 42);
  return prepareDataset(
    ingestDataset({
      datasetKey: `synthetic-${citiesPerCountry * 4}`,
      cities: dataset.cities.map((city) => ({
        code: city.code,
        name: city.name,
        latitudeDegrees: (city.latitudeRadians * 180) / Math.PI,
        longitudeDegrees: (city.longitudeRadians * 180) / Math.PI,
        yearlyRoadAlphaDegrees: { 2000: 5 },
      })),
      edges: dataset.edges.map((edge) => ({
        originCode: dataset.cities[edge.originIndex]?.code ?? '',
        destinationCode: dataset.cities[edge.destinationIndex]?.code ?? '',
      })),
    }),
  );
}

function measure(label, iterations, fn) {
  const timings = [];
  let checksum = 0;
  for (let index = 0; index < iterations; index += 1) {
    const startedAt = performance.now();
    checksum += fn();
    timings.push(performance.now() - startedAt);
  }
  const total = timings.reduce((sum, value) => sum + value, 0);
  const sorted = [...timings].sort((left, right) => left - right);
  return {
    label,
    iterations,
    checksum,
    meanMs: total / iterations,
    minMs: sorted[0] ?? 0,
    maxMs: sorted[sorted.length - 1] ?? 0,
  };
}

function formatMs(value) {
  return `${value.toFixed(2)} ms`;
}

async function main() {
  mkdirSync(REPORT_ROOT, { recursive: true });
  const report = [];

  for (const citiesPerCountry of SCENARIOS) {
    const preparedDataset = toPreparedDataset(citiesPerCountry);
    const staticTown = computeStaticTownPrecomputeOracle(preparedDataset, {
      sectorCount: SECTOR_COUNT,
      neighborLimit: NEIGHBOR_LIMIT,
    });

    const selection = measure(
      `selection-${citiesPerCountry * 4}`,
      ITERATIONS,
      () => rebuildStaticTownNeighborSelection(staticTown, NEIGHBOR_LIMIT).overlapCandidateCounts[0] ?? 0,
    );

    const fullRebuild = measure(
      `full-${citiesPerCountry * 4}`,
      Math.max(2, Math.ceil(ITERATIONS / 2)),
      () => computeStaticTownPrecomputeOracle(preparedDataset, {
        sectorCount: SECTOR_COUNT,
        neighborLimit: NEIGHBOR_LIMIT,
      }).overlapCandidateCounts[0] ?? 0,
    );

    report.push({
      cityCount: preparedDataset.cities.length,
      edgeCount: preparedDataset.edges.length,
      sectorCount: SECTOR_COUNT,
      neighborLimit: NEIGHBOR_LIMIT,
      selection,
      fullRebuild,
    });
  }

  const payload = {
    generatedAtIso: new Date().toISOString(),
    report,
  };

  writeFileSync(REPORT_JSON, `${JSON.stringify(payload, null, 2)}\n`);
  writeFileSync(
    REPORT_MD,
    [
      '# Static Town Selection Benchmark',
      '',
      `Generated at: ${payload.generatedAtIso}`, 
      '',
      ...report.flatMap((entry) => [
        `## ${entry.cityCount} cities`,
        `- edges: ${entry.edgeCount}`,
        `- selection: ${formatMs(entry.selection.meanMs)} mean (${entry.selection.minMs.toFixed(2)} to ${entry.selection.maxMs.toFixed(2)})`,
        `- full rebuild: ${formatMs(entry.fullRebuild.meanMs)} mean (${entry.fullRebuild.minMs.toFixed(2)} to ${entry.fullRebuild.maxMs.toFixed(2)})`,
        `- checksum: ${entry.selection.checksum + entry.fullRebuild.checksum}`,
        '',
      ]),
    ].join('\n'),
  );

  console.log(JSON.stringify(payload, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
