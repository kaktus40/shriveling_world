#!/usr/bin/env node
import { spawn, execSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { existsSync, readdirSync, readFileSync, rmSync, renameSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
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
        socket.on('message', (data) => {
            client.lastMessageMs = Date.now();
            try {
                const msg = JSON.parse(data.toString());
                if (msg.type === 'console') {
                    const line = `[NAV-${msg.level.toUpperCase()}] ${msg.message}`;
                    if (msg.level === 'error') console.error(line); else console.warn(line);
                }
            } catch { /* heartbeat/progress: ignoré */ }
        });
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

async function waitForReport(mode, profile) {
    console.log(`\nAttente du rapport pour [${mode.toUpperCase()}][${profile}]...`);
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
        // Exclut les rapports déjà taggés par profil : chaque page ne valide que SON rapport fraîchement écrit.
        const match = files.find(f => f.includes(mode) && f.endsWith('.json') && !f.endsWith('.heartbeat.json') && !f.includes('.profile-'));
        
        if (match) {
            const filepath = join(REPORT_ROOT, match);
            const content = readFileSync(filepath, 'utf8');
            if (content.length > 0) {
                const report = JSON.parse(content);
                if (report.status === 'error') {
                    console.error(`\n❌ Erreur dans le benchmark [${mode.toUpperCase()}]: ${report.error}`);
                    return false;
                }
                // Tagge le rapport par profil pour que la synthèse agrège les deux profils
                // et que la prochaine exécution ne re-matche pas ce fichier.
                let tagged = match;
                try {
                    tagged = match.replace(/\.json$/, `.profile-${profile}.json`);
                    if (tagged !== match) renameSync(filepath, join(REPORT_ROOT, tagged));
                } catch { /* renommage best-effort */ }
                console.log(`✅ Rapport détecté et validé: ${tagged}`);
                return true;
            }
        }
        await new Promise(r => setTimeout(r, 2000));
    }
    console.error(`\n❌ Timeout: Rapport non généré pour [${mode.toUpperCase()}]`);
    return false;
}

async function runBenchmark(mode, profile) {
    let browserChild = null;
    let browserKillPattern = null;
    console.log(`\n=== Préparation mode: ${mode.toUpperCase()} [${profile}] ===`);
    if (existsSync(REPORT_ROOT)) {
        const files = readdirSync(REPORT_ROOT);
        // On préserve les rapports déjà taggés par profil (agrégés ensuite par la synthèse).
        for (const f of files) if (f.includes(mode) && !f.includes('.profile-')) rmSync(join(REPORT_ROOT, f));
    }

    // Un profil par page : le 2e profil dans la même page se dégrade sur iGPU
    // (webgpu 750 ms seul → ~20 s après webgl2, et réciproquement).
    const url = `http://localhost:5173/benchmarks/${mode}?wsPort=${WS_PORT}&profile=${profile}`;
    console.log(`\nAttente de disponibilité de ${url}...`);

    for(let i=0; i<10; i++) {
        try { await fetch(url); break; } catch(e) { await new Promise(r => setTimeout(r, 2000)); }
    }
    
    const cmd = platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'start' : 'xdg-open';
    if (platform() !== 'darwin' && platform() !== 'win32') {
        const bravePath = '/usr/bin/brave';
        const firefoxPath = '/usr/bin/firefox';
        const browser = process.env.BENCH_BROWSER ?? 'brave';
        if (browser === 'firefox' && existsSync(firefoxPath)) {
            // Profil dédié + WebGPU forcé. Par défaut on laisse le navigateur choisir son GPU
            // (portable sur toutes les machines). Si BENCH_GPU_OFFLOAD=1, on force le GPU dédié
            // (utile sur les portable hybrides où l'iGPU pilote l'affichage).
            const ffProfile = resolve(process.env.BENCH_FF_PROFILE ?? '/tmp/bench-firefox-profile');
            // user.js réécrit à CHAQUE lancement : après un kill du processus, Firefox propose sinon
            // le « mode sans échec » au démarrage suivant sur ce profil (crashes cumulés).
            mkdirSync(ffProfile, { recursive: true });
            writeFileSync(join(ffProfile, 'user.js'), [
                'user_pref("dom.webgpu.enabled", true);',
                'user_pref("browser.shell.checkDefaultBrowser", false);',
                'user_pref("browser.aboutwelcome.enabled", false);',
                'user_pref("datareporting.policy.firstRunURL", "");',
                'user_pref("browser.sessionstore.resume_from_crash", false);',
                'user_pref("toolkit.startup.max_resumed_crashes", 1000000);',
                'user_pref("browser.warnOnQuit", false);',
                '',
            ].join('\n'));
            // Purge immédiate de l'état de session (cas d'un kill -9 d'une exécution précédente).
            try { rmSync(join(ffProfile, 'sessionstore-backups'), { recursive: true, force: true }); } catch { /* ignore */ }
            for (const f of ['sessionstore.json5', 'sessionstore-old.json5', 'sessionstore-recovery.json5']) {
                try { rmSync(join(ffProfile, f), { force: true }); } catch { /* ignore */ }
            }
            const env = { ...process.env };
            if (process.env.BENCH_GPU_OFFLOAD) {
                env.__NV_PRIME_RENDER_OFFLOAD = '1';
                env.__GLX_VENDOR_LIBRARY_NAME = 'nvidia';
                env.VK_DRIVER_FILES = '/usr/share/vulkan/icd.d/nvidia_icd.json';
                env.VK_ICD_FILENAMES = '/usr/share/vulkan/icd.d/nvidia_icd.json';
                env.__EGL_VENDOR_LIBRARY_FILENAMES = '/usr/share/glvnd/egl_vendor.d/10_nvidia.json';
            }
            const child = spawn(firefoxPath, ['--profile', ffProfile, '--no-remote', '--new-window', url], {
                detached: true,
                stdio: 'ignore',
                env,
            });
            child.unref();
            browserChild = child;
            browserKillPattern = ffProfile;
        } else if (existsSync(bravePath)) {
            const angle = process.env.BENCH_ANGLE ?? 'vulkan';
            const flags = ['--ozone-platform=x11', '--enable-unsafe-webgpu', '--no-first-run', '--disable-session-crashed-bubble', '--hide-crash-restore-bubble', `--use-angle=${angle}`];
            if (angle === 'vulkan') flags.push('--use-gl=angle', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan');
            const braveProfile = '/tmp/bench-brave-profile';
            const child = spawn(bravePath, [...flags, `--user-data-dir=${braveProfile}`, url], { detached: true, stdio: 'ignore' });
            child.unref();
            browserChild = child;
            browserKillPattern = braveProfile;
        } else {
            execSync(`${cmd} "${url}"`);
        }
    } else {
        execSync(`${cmd} "${url}"`);
    }
    const report = await waitForReport(mode, profile);
    // Fermer le navigateur : chaque profil doit démarrer dans une page/neuve, sans contexte résident.
    // Arrêt PROPRE d'abord (SIGTERM au groupe, attente de la sortie) puis SIGKILL en secours — un
    // kill -9 direct fait proposer le « mode sans échec » au lancement Firefox suivant.
    if (browserChild) {
        try { process.kill(-browserChild.pid, 'SIGTERM'); } catch { /* déjà mort */ }
        let exited = false;
        for (let i = 0; i < 10; i += 1) {
            await new Promise(r => setTimeout(r, 500));
            try { process.kill(-browserChild.pid, 0); } catch { exited = true; break; }
        }
        if (!exited) { try { process.kill(-browserChild.pid, 'SIGKILL'); } catch { /* ignore */ } }
        browserChild = null;
    }
    if (browserKillPattern) {
        try { execSync(`pkill -9 -f "${browserKillPattern}"`, { stdio: 'ignore' }); } catch { /* rien à tuer */ }
    }
    // Purge de l'état de session : sans ça, Firefox réouvre sur le dialogue « démarrage inhabituel ».
    if (browserKillPattern) {
        try { rmSync(join(browserKillPattern, 'sessionstore-backups'), { recursive: true, force: true }); } catch { /* ignore */ }
        for (const f of ['sessionstore.json5', 'sessionstore-old.json5', 'sessionstore-recovery.json5']) {
            try { rmSync(join(browserKillPattern, f), { force: true }); } catch { /* ignore */ }
        }
    }
    await new Promise(r => setTimeout(r, 2000));
    return report;
}

try {
    // Purge des fenêtres/navigateurs résiduels d'exécutions précédentes : des contextes GPU
    // orphelins font perdre son contexte WebGL2 au static town 5000 du profil suivant.
    try { execSync('pkill -9 -f "bench-firefox-profile"', { stdio: 'ignore' }); } catch { /* rien */ }
    try { execSync('pkill -9 -f "bench-brave-profile"', { stdio: 'ignore' }); } catch { /* rien */ }

    await new Promise(r => vite.stdout.on('data', (d) => d.toString().includes('ready') && r()));

    for (const mode of modes) {
        execSync(`node scripts/generate-benchmark-dataset.mjs ${mode}`, { stdio: 'inherit' });
        let success = true;
        for (const profile of ['webgpu', 'webgl2']) {
            success = await runBenchmark(mode, profile);
            if (!success) process.exit(1);
        }
    }
    console.log('\nTous les benchmarks sont terminés. Lancement de la synthèse...');
    execSync('node scripts/synthesize-benchmarks.mjs', { stdio: 'inherit' });
} finally {
    vite.kill();
    if (wsServer) wsServer.close();
    process.exit(0);
}
