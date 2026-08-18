#!/usr/bin/env node
import { spawn, execSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { platform } from 'node:os';
import { WebSocketServer } from 'ws';

const modes = ['parity', 'performance'];
const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');
const WS_PORT = Number(process.env.BENCHMARK_WS_PORT ?? 5190);

try { execSync('pkill -f vite'); console.log('Processus Vite nettoyé.'); } catch (e) {}

console.log('--- Démarrage du serveur Vite ---');
const vite = spawn('npx', ['vite', 'dev', '--port', '5173', '--strictPort'], { stdio: 'pipe', shell: true });

// --- Serveur WebSocket: permet au serveur de vérifier activement que le client (page du benchmark) est vivant ---
const wsClients = new Map(); // mode -> { socket, lastMessageMs, lastPongMs }
let wsServer = null;
try {
    wsServer = new WebSocketServer({ port: WS_PORT });
    wsServer.on('connection', (socket, req) => {
        let mode = 'unknown';
        try { mode = new URL(req.url, `http://localhost:${WS_PORT}`).searchParams.get('mode') ?? 'unknown'; } catch (e) {}
        const client = { socket, mode, lastMessageMs: Date.now(), lastPongMs: Date.now() };
        wsClients.set(mode, client);
        console.log(`🔌 Client benchmark [${mode.toUpperCase()}] connecté au canal de supervision.`);
        socket.on('message', () => { client.lastMessageMs = Date.now(); });
        socket.on('pong', () => { client.lastPongMs = Date.now(); });
        socket.on('close', () => { if (wsClients.get(mode) === client) { wsClients.delete(mode); console.log(`🔌 Client [${mode.toUpperCase()}] déconnecté.`); } });
    });
    console.log(`Canal de supervision WebSocket sur le port ${WS_PORT}.`);
} catch (e) {
    console.error(`Impossible de démarrer le canal WebSocket (port ${WS_PORT}): ${e.message}`);
}

// Vérifie que le client est toujours actif en lui envoyant un ping (le navigateur répond au pong
// au niveau du protocole, même si son fil d'exécution JS est occupé).
function verifyClientAlive(mode, pingTimeoutMs) {
    const client = wsClients.get(mode);
    if (!client || client.socket.readyState !== 1 /* OPEN */) return Promise.resolve(false);
    return new Promise((resolve) => {
        let settled = false;
        const before = client.lastPongMs;
        const finish = (alive) => { if (!settled) { settled = true; clearInterval(check); clearTimeout(timer); resolve(alive); } };
        client.socket.once('close', () => finish(false));
        client.socket.ping();
        const timer = setTimeout(() => finish(false), pingTimeoutMs);
        const check = setInterval(() => { if (client.lastPongMs > before) finish(true); }, 250);
    });
}

async function waitForReport(mode) {
    console.log(`\nAttente du rapport pour [${mode.toUpperCase()}]...`);
    const startTime = Date.now();
    const timeout = Number(process.env.BENCHMARK_TIMEOUT_MS ?? 1800000); // 30 minutes
    const heartbeatTimeout = Number(process.env.BENCHMARK_HEARTBEAT_TIMEOUT_MS ?? 300000); // 5 minutes sans heartbeat
    const pingTimeout = Number(process.env.BENCHMARK_PING_TIMEOUT_MS ?? 10000); // 10s pour répondre au ping
    const heartbeatPath = join(REPORT_ROOT, `${mode}.heartbeat.json`);
    let lastHeartbeatMs = 0;

    while (Date.now() - startTime < timeout) {
        if (existsSync(heartbeatPath)) {
            const mtime = statSync(heartbeatPath).mtimeMs;
            if (mtime !== lastHeartbeatMs) {
                lastHeartbeatMs = mtime;
                let progress = '';
                try {
                    const hb = JSON.parse(readFileSync(heartbeatPath, 'utf8'));
                    if (Number.isFinite(hb.runsCompleted)) progress = ` — ${hb.runsCompleted}/${hb.totalRuns ?? '?'} passes (${hb.percent ?? 0}%)`;
                } catch { /* heartbeat partiellement écrit : on ignore */ }
                console.log(`💓 Heartbeat [${mode.toUpperCase()}]: ${((Date.now() - startTime)/1000).toFixed(0)}s écoulées${progress}`);
            }
            if (Date.now() - mtime > heartbeatTimeout) {
                console.log(`💤 Heartbeat silencieux depuis ${heartbeatTimeout/1000}s — vérification que le client est toujours actif...`);
                const alive = await verifyClientAlive(mode, pingTimeout);
                if (alive) {
                    console.log(`✅ Client [${mode.toUpperCase()}] actif (pong reçu) — le benchmark continue, on prolonge l'attente.`);
                    lastHeartbeatMs = Date.now(); // évite de re-sonder à chaque itération
                } else {
                    console.error(`\n❌ Timeout heartbeat: navigateur injoignable depuis ${heartbeatTimeout/1000}s pour [${mode.toUpperCase()}]`);
                    return false;
                }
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
    
    const url = `http://localhost:5173/benchmarks/${mode}?wsPort=${WS_PORT}`;
    console.log(`\nAttente de disponibilité de ${url}...`);
    
    for(let i=0; i<10; i++) {
        try { await fetch(url); break; } catch(e) { await new Promise(r => setTimeout(r, 2000)); }
    }
    
    const cmd = platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'start' : 'xdg-open';
    if (platform() !== 'darwin' && platform() !== 'win32') {
        const bravePath = '/usr/bin/brave';
        if (existsSync(bravePath)) {
            const child = spawn(bravePath, [
                '--ozone-platform=x11',
                '--enable-unsafe-webgpu',
                '--use-gl=angle',
                '--use-angle=vulkan',
                '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
                url,
            ], { detached: true, stdio: 'ignore' });
            child.unref();
        } else {
            execSync(`${cmd} "${url}"`);
        }
    } else {
        execSync(`${cmd} "${url}"`);
    }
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
    if (wsServer) wsServer.close();
    process.exit(0);
}
