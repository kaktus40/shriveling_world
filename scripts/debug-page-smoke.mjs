import { chromium } from '@playwright/test';

const URL = 'http://localhost:5173/debug';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'] });
const page = await browser.newPage();

const consoleErrors = [];
page.on('console', (msg) => {
	const text = msg.text();
	if (msg.type() === 'error' || text.includes('[STEP]') || text.includes('error')) {
		consoleErrors.push(`${msg.type()}: ${text.slice(0, 220)}`);
	}
});
page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + String(err).slice(0, 220)));

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);

async function clickButton(label) {
	const button = page.locator(`button:has-text("${label}")`).first();
	await button.click();
}

// 1. Charger 5000 villes
console.log('--- LOAD 5000');
await clickButton('Charger 5000 villes');
await page.waitForFunction(() => {
	const el = document.querySelector('.status');
	return el && (el.textContent.includes('prêt') || el.textContent.includes('Échec'));
}, null, { timeout: 180000 });
console.log('STATUS:', await page.locator('.status').textContent());

// 2. Basculer webgl2
console.log('--- SWITCH WEBGL2');
await page.locator('button:has-text("WebGL2")').first().click();
await page.waitForTimeout(6000);
console.log('STATUS:', await page.locator('.status').textContent());

// 3. Changer d'année (2e bouton d'année si présent)
console.log('--- CHANGE YEAR');
const yearButtons = page.locator('.years button');
if (await yearButtons.count() > 1) {
	await yearButtons.nth(1).click();
	console.log('clicked year #2; active:', await yearButtons.nth(1).textContent());
} else {
	console.log('no year buttons rendered');
}

// 4. Projection : changer end + slider
console.log('--- PROJECTION');
await page.locator('select').nth(1).selectOption('Mercator');
await page.locator('input[type="range"]').fill('35');
await page.waitForTimeout(3000);
console.log('projection applied');

// Collecte des chronos affichés
const steps = await page.locator('.step-row, .step-error').allTextContents();
console.log('--- CORE STEPS (top 20):');
for (const s of steps.slice(0, 20)) console.log('  ', s.replace(/\s+/g, ' ').trim());

console.log('--- CONSOLE ERRORS:', consoleErrors.length);
for (const e of consoleErrors.slice(0, 12)) console.log('  ', e);

await browser.close();
