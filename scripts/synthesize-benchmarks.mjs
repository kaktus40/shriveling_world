#!/usr/bin/env node
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');

if (!existsSync(REPORT_ROOT)) {
    console.error('Répertoire de rapports introuvable:', REPORT_ROOT);
    process.exit(1);
}

const files = readdirSync(REPORT_ROOT).filter(f => f.endsWith('.json') && !f.endsWith('.heartbeat.json') && !f.includes('ERROR'));

if (files.length === 0) {
    console.error('Aucun rapport trouvé dans', REPORT_ROOT);
    process.exit(1);
}

const reports = files
    .map(f => JSON.parse(readFileSync(resolve(REPORT_ROOT, f), 'utf8')))
    .filter(r => r.benchmarkMode === 'parity' || r.benchmarkMode === 'performance');

if (reports.length === 0) {
    console.error('Aucun rapport valide trouvé dans', REPORT_ROOT);
    process.exit(1);
}

function average(values) { return values.reduce((a, b) => a + b, 0) / values.length; }

console.log('\n======================================================================');
console.log('BILAN DES BENCHMARKS (Synthèse)');
console.log('======================================================================');

const stageKeys = [
    ['pipelinePrepareMs', 'Pipeline prepare'],
    ['curvesMs', 'Curves'],
    ['gpuAlphaChainBuildMs', 'GPU alpha chain'],
    ['fusedConesMs', 'Fused cones'],
    ['finalConesMs', 'Final cones'],
    ['totalMs', 'Total'],
];

function profileAlgorithmColumns(report) {
    return [...new Set(report.runs.map(run => `${run.profile}|exhaustive`))].sort();
}

console.log('\n--- DURÉES MOYENNES PAR ÉTAPE (ms), PAR PROFIL ---');
for (const report of reports) {
    const columns = profileAlgorithmColumns(report);
    const header = `  ${'Étape'.padEnd(18)} | ${columns.map(col => {
        const [profile] = col.split('|');
        return `${profile.toUpperCase()}`.padStart(13);
    }).join(' | ')}`;
    console.log(`\nBenchmark [${report.benchmarkMode.toUpperCase()}] — ${report.cityCount} villes, ${report.runs.length} passes`);
    console.log(header);
    console.log('  ' + '-'.repeat(header.length - 2));
    for (const [key, label] of stageKeys) {
        const cells = columns.map((col) => {
            const [profile] = col.split('|');
            const runs = report.runs.filter(run => run.profile === profile);
            return runs.length ? average(runs.map(run => run.stageDurations[key] ?? 0)).toFixed(1).padStart(13) : '-'.padStart(13);
        });
        console.log(`  ${label.padEnd(18)} | ${cells.join(' | ')}`);
    }
}

// Agrégation parité
const parityComparisons = reports.flatMap(r => r.comparisons || []);
console.log('\n--- DIVERGENCES (FusedCones vs CPU) ---');
const parity = parityComparisons.filter(c => c.kind === 'cpu' && c.stage === 'fused-cones');
for (const p of parity.slice(0, 20)) {
    const pct = p.stats.sampleCount ? (p.stats.mismatchCount / p.stats.sampleCount * 100).toFixed(1) : '0.0';
    console.log(`  ${p.otherProfile.padEnd(6)} vs CPU | y${p.year} | MaxAbs ${p.stats.maxAbs.toExponential(2)} Mean ${p.stats.meanAbs.toExponential(2)} StdDev ${p.stats.stdDevAbs.toExponential(2)} | Mismatch ${pct}% ${p.stats.mismatchCount}/${p.stats.sampleCount}`);
}
const parityProfile = parityComparisons.filter(c => c.kind === 'profile' && c.stage === 'fused-cones');
if (parityProfile.length) {
    console.log('\n--- DIVERGENCES (WebGL2 vs WebGPU, FusedCones) ---');
    for (const p of parityProfile.slice(0, 10)) {
        const pct = p.stats.sampleCount ? (p.stats.mismatchCount / p.stats.sampleCount * 100).toFixed(1) : '0.0';
        console.log(`  ${p.profile} vs ${p.otherProfile} | Cône ${(p.coneLengthMeters/1e6).toFixed(0)}M | MaxAbs ${p.stats.maxAbs.toExponential(2)} Mean ${p.stats.meanAbs.toExponential(2)} StdDev ${p.stats.stdDevAbs.toExponential(2)} | Mismatch ${pct}%`);
    }
}

// GPU alpha chain parity (integrated into production pipeline)
const gpuAlphaParity = parityComparisons.filter(c => c.kind === 'cpu' && c.stage === 'gpu-alpha-chain');
if (gpuAlphaParity.length > 0) {
    console.log('\n--- GPU ALPHA CHAIN PARITY (CPU oracle vs GPU) ---');
    for (const p of gpuAlphaParity) {
        const skipped = reports.flatMap(r => r.skippedErrors ?? []).filter(s => s.includes(`gpu-alpha-chain-${p.otherProfile}`));
        if (skipped.length) {
            console.log(`  [${p.otherProfile.toUpperCase()}] skipped: ${skipped[0]}`);
        } else {
            console.log(`  [${p.otherProfile.toUpperCase()}] mismatches: ${p.stats.mismatchCount} | maxAbs: ${p.stats.maxAbs.toExponential(2)} | meanAbs: ${p.stats.meanAbs.toExponential(2)} | stdDev: ${p.stats.stdDevAbs.toExponential(2)} | samples: ${p.stats.sampleCount}`);
        }
    }
} else {
    console.log('\n--- GPU ALPHA CHAIN PARITY: N/A (no real GPU / SwiftShader) ---');
}
