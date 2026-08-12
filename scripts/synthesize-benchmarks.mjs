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

// Durée moyenne de chaque étape, par profil
const stageKeys = [
    ['pipelinePrepareMs', 'Pipeline prepare'],
    ['alphaPrecomputeMs', 'Alpha precompute'],
    ['fusedConesMs', 'Fused cones'],
    ['finalConesMs', 'Final cones'],
    ['totalMs', 'Total'],
];

console.log('\n--- DURÉES MOYENNES PAR ÉTAPE (ms) ---');
for (const report of reports) {
    const profileSet = [...new Set(report.runs.map(run => run.profile))];
    const header = `  ${'Étape'.padEnd(18)} | ${profileSet.map(p => p.toUpperCase().padStart(10)).join(' | ')}`;
    console.log(`\nBenchmark [${report.benchmarkMode.toUpperCase()}] — ${report.cityCount} villes, ${report.runs.length} passes`);
    console.log(header);
    console.log('  ' + '-'.repeat(header.length - 2));
    for (const [key, label] of stageKeys) {
        const cells = profileSet.map((p) => {
            const runs = report.runs.filter(run => run.profile === p);
            return runs.length ? average(runs.map(run => run.stageDurations[key] ?? 0)).toFixed(1).padStart(10) : '-'.padStart(10);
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
