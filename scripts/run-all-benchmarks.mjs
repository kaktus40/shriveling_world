#!/usr/bin/env node
import { spawn, execSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { platform } from 'node:os';

const modes = ['parity', 'performance'];
const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');

try { execSync('pkill -f vite'); console.log('Processus Vite nettoyé.'); } catch (e) {}

console.log('--- Démarrage du serveur Vite ---');
const vite = spawn('npx', ['vite', 'dev', '--port', '5173', '--strictPort'], { stdio: 'pipe', shell: true });

async function waitForReport(mode) {
    console.log(`\nAttente du rapport pour [${mode.toUpperCase()}]...`);
    const startTime = Date.now();
    const timeout = 1200000; // 20 minutes
    const heartbeatTimeout = 180000; // 3 minutes sans heartbeat
    const heartbeatPath = join(REPORT_ROOT, `${mode}.heartbeat.json`);
    let lastHeartbeatMs = 0;

    while (Date.now() - startTime < timeout) {
        if (existsSync(heartbeatPath)) {
            const mtime = statSync(heartbeatPath).mtimeMs;
            if (mtime !== lastHeartbeatMs) {
                lastHeartbeatMs = mtime;
                console.log(`💓 Heartbeat [${mode.toUpperCase()}]: ${((Date.now() - startTime)/1000).toFixed(0)}s écoulées`);
            }
            if (Date.now() - mtime > heartbeatTimeout) {
                console.error(`\n❌ Timeout heartbeat: navigateur inactif depuis ${heartbeatTimeout/1000}s pour [${mode.toUpperCase()}]`);
                return false;
            }
        }
        if (!existsSync(REPORT_ROOT)) {
            await new Promise(r => setTimeout(r, 5000));
            continue;
        }

        const files = readdirSync(REPORT_ROOT);
        const match = files.find(f => f.includes(mode) && f.endsWith('.json') && !f.endsWith('.heartbeat.json'));
        
        if (match) {
            const filepath = join(REPORT_ROOT, match);
            const content = readFileSync(filepath, 'utf8');
            if (content.length > 0) {
                const report = JSON.parse(content);
                if (report.status === 'error') {
                    console.error(`\n❌ Erreur dans le benchmark [${mode.toUpperCase()}]: ${report.error}`);
                    return false;
                }
                console.log(`✅ Rapport détecté et validé: ${match}`);
                return true;
            }
        }
        await new Promise(r => setTimeout(r, 2000));
    }
    console.error(`\n❌ Timeout: Rapport non généré pour [${mode.toUpperCase()}]`);
    return false;
}

async function runBenchmark(mode) {
    console.log(`\n=== Préparation mode: ${mode.toUpperCase()} ===`);
    if (existsSync(REPORT_ROOT)) {
        const files = readdirSync(REPORT_ROOT);
        for (const f of files) if (f.includes(mode)) rmSync(join(REPORT_ROOT, f));
    }
    execSync(`node scripts/generate-benchmark-dataset.mjs ${mode}`, { stdio: 'inherit' });
    
    const url = `http://localhost:5173/benchmarks/${mode}`;
    console.log(`\nAttente de disponibilité de ${url}...`);
    
    for(let i=0; i<10; i++) {
        try { await fetch(url); break; } catch(e) { await new Promise(r => setTimeout(r, 2000)); }
    }
    
    const cmd = platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'start' : 'xdg-open';
    execSync(`${cmd} "${url}"`);
    return await waitForReport(mode);
}

try {
    await new Promise(r => vite.stdout.on('data', (d) => d.toString().includes('ready') && r()));
    
    for (const mode of modes) {
        const success = await runBenchmark(mode);
        if (!success) process.exit(1);
    }
    console.log('\nTous les benchmarks sont terminés. Lancement de la synthèse...');
    execSync('node scripts/synthesize-benchmarks.mjs', { stdio: 'inherit' });
} finally {
    vite.kill();
    process.exit(0);
}
