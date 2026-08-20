#!/usr/bin/env node
import { spawn, execSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { platform } from 'node:os';

const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');
const MODE = 'gpu-alpha-chain';

try { execSync('pkill -f vite'); console.log('Processus Vite nettoyé.'); } catch (e) {}

console.log('--- Démarrage du serveur Vite ---');
const vite = spawn('npx', ['vite', 'dev', '--port', '5173', '--strictPort'], { stdio: 'pipe', shell: true });

await new Promise(r => vite.stdout.on('data', (d) => d.toString().includes('ready') && r()));

const url = `http://localhost:5173/benchmarks/gpu-alpha-chain`;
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

console.log('\n⏳ Navigateur lancé. Vérifiez la page gpu-alpha-chain pour les résultats.');
console.log('Appuyez sur Ctrl+C pour arrêter le serveur Vite quand vous avez terminé.');

// Keep the process alive
process.on('SIGINT', () => {
    console.log('\nArrêt du serveur Vite...');
    vite.kill();
    process.exit(0);
});

await new Promise(() => {}); // Keep alive indefinitely
