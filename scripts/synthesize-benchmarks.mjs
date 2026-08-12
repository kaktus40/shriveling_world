#!/usr/bin/env node
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');

if (!existsSync(REPORT_ROOT)) {
    console.error('Répertoire de rapports introuvable:', REPORT_ROOT);
    process.exit(1);
}

const files = readdirSync(REPORT_ROOT).filter(f => f.endsWith('.json') && !f.includes('ERROR'));

if (files.length === 0) {
    console.error('Aucun rapport trouvé dans', REPORT_ROOT);
    process.exit(1);
}

const reports = files.map(f => JSON.parse(readFileSync(resolve(REPORT_ROOT, f), 'utf8')));

function average(values) { return values.reduce((a, b) => a + b, 0) / values.length; }

console.log('\n======================================================================');
console.log('BILAN DES BENCHMARKS (Synthèse)');
console.log('======================================================================');

// Agrégation des performances
const perfStats = new Map();
for (const report of reports) {
    for (const run of report.runs) {
        const key = `${run.profile}|${run.coneLengthMeters}`;
        if (!perfStats.has(key)) perfStats.set(key, { total: [], fused: [], final: [] });
        const stats = perfStats.get(key);
        stats.total.push(run.stageDurations.totalMs);
        stats.fused.push(run.stageDurations.fusedConesMs);
        stats.final.push(run.stageDurations.finalConesMs);
    }
}

console.log('\n--- TEMPS MOYEN PAR PROFIL (Readback) ---');
for (const [key, val] of perfStats.entries()) {
    const [profile, length] = key.split('|');
    console.log(`  ${profile.padEnd(8)} | Cône ${(Number(length)/1e6).toFixed(0)}M | Total: ${average(val.total).toFixed(0)}ms | Fused: ${average(val.fused).toFixed(0)}ms | Final: ${average(val.final).toFixed(0)}ms`);
}

// Agrégation parité
const parityComparisons = reports.flatMap(r => r.comparisons || []);
console.log('\n--- DIVERGENCES (MaxAbs, FusedCones) ---');
const parity = parityComparisons.filter(c => c.kind === 'profile' && c.stage === 'fused-cones');
for (const p of parity.slice(0, 20)) {
    console.log(`  ${p.profile.padEnd(6)} vs ${p.otherProfile.padEnd(6)} | Cône ${(p.coneLengthMeters/1e6).toFixed(0)}M | MaxAbs: ${p.stats.maxAbs.toExponential(2)} | Mismatches: ${p.stats.mismatchCount}`);
}
