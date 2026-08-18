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
    ['gpuAlphaChainBuildMs', 'GPU alpha chain'],
    ['alphaPrecomputeMs', 'Alpha precompute'],
    ['fusedConesMs', 'Fused cones'],
    ['finalConesMs', 'Final cones'],
    ['totalMs', 'Total'],
];

const ALGORITHM_LABELS = { bidirectional: 'bidir', exhaustive: 'exhau' };

function profileAlgorithmColumns(report) {
    return [...new Set(report.runs.map(run => `${run.profile}|${run.algorithm ?? 'bidirectional'}`))].sort();
}

// GPU alpha chain parity is now integrated into the main comparison section (see 'cpu' kind comparisons with stage 'gpu-alpha-chain')

console.log('\n--- DURÉES MOYENNES PAR ÉTAPE (ms), PAR ALGORITHME D\'INTERSECTION ---');
for (const report of reports) {
    const columns = profileAlgorithmColumns(report);
    const header = `  ${'Étape'.padEnd(18)} | ${columns.map(col => {
        const [profile, algorithm] = col.split('|');
        return `${profile.toUpperCase()}-${ALGORITHM_LABELS[algorithm] ?? algorithm}`.padStart(13);
    }).join(' | ')}`;
    console.log(`\nBenchmark [${report.benchmarkMode.toUpperCase()}] — ${report.cityCount} villes, ${report.runs.length} passes`);
    console.log(header);
    console.log('  ' + '-'.repeat(header.length - 2));
    for (const [key, label] of stageKeys) {
        const cells = columns.map((col) => {
            const [profile, algorithm] = col.split('|');
            const runs = report.runs.filter(run => run.profile === profile && (run.algorithm ?? 'bidirectional') === algorithm);
            return runs.length ? average(runs.map(run => run.stageDurations[key] ?? 0)).toFixed(1).padStart(13) : '-'.padStart(13);
        });
        console.log(`  ${label.padEnd(18)} | ${cells.join(' | ')}`);
    }
}

// Détail des étapes qui divergent le plus entre les deux algorithmes d'intersection
console.log('\n--- ÉCARTS MOYENS bidir vs exhau PAR ÉTAPE (ms) ---');
for (const report of reports) {
    const columns = profileAlgorithmColumns(report);
    const profiles = [...new Set(columns.map(col => col.split('|')[0]))].sort();
    const header = `  ${'Étape'.padEnd(18)} | ${profiles.map(p => p.toUpperCase().padStart(13)).join(' | ')}`;
    console.log(`\nBenchmark [${report.benchmarkMode.toUpperCase()}] — ${report.cityCount} villes`);
    console.log(header);
    console.log('  ' + '-'.repeat(header.length - 2));
    for (const [key, label] of stageKeys) {
        const cells = profiles.map((profile) => {
            const bidir = report.runs.filter(run => run.profile === profile && (run.algorithm ?? 'bidirectional') === 'bidirectional');
            const exhau = report.runs.filter(run => run.profile === profile && run.algorithm === 'exhaustive');
            if (!bidir.length || !exhau.length) return '-'.padStart(13);
            const delta = average(exhau.map(run => run.stageDurations[key] ?? 0)) - average(bidir.map(run => run.stageDurations[key] ?? 0));
            return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`.padStart(13);
        });
        console.log(`  ${label.padEnd(18)} | ${cells.join(' | ')}`);
    }
}

// Agrégation parité
const parityComparisons = reports.flatMap(r => r.comparisons || []);
console.log('\n--- DIVERGENCES (MaxAbs, FusedCones) ---');
const parity = parityComparisons.filter(c => c.kind === 'profile' && c.stage === 'fused-cones');
for (const p of parity.slice(0, 20)) {
    console.log(`  ${p.profile.padEnd(6)} vs ${p.otherProfile.padEnd(6)} | Cône ${(p.coneLengthMeters/1e6).toFixed(0)}M | MaxAbs: ${p.stats.maxAbs.toExponential(2)} | Mismatches: ${p.stats.mismatchCount}`);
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
            console.log(`  [${p.otherProfile.toUpperCase()}] mismatches: ${p.stats.mismatchCount} | maxAbs: ${p.stats.maxAbs.toExponential(2)} | samples: ${p.stats.sampleCount}`);
        }
    }
} else {
    console.log('\n--- GPU ALPHA CHAIN PARITY: N/A (no real GPU / SwiftShader) ---');
}
