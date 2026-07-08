import { existsSync } from 'node:fs';

import { defineConfig, devices } from '@playwright/test';

const chromeExecutablePath = [
	process.env.PLAYWRIGHT_BROWSER_PATH,
	process.env.PLAYWRIGHT_BROWSER_BINARY,
	'/usr/bin/brave-beta',
	'/usr/bin/google-chrome-stable',
	'/usr/bin/google-chrome',
	'/usr/bin/chromium',
	'/usr/bin/chromium-browser',
].find((path) => existsSync(path));

if (!chromeExecutablePath) {
	throw new Error('No Chrome executable found for benchmark runs');
}

const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: './tests/e2e/benchmarks',
	testMatch: ['**/*-benchmark.spec.ts'],
	outputDir: '/tmp/shriveling_world_playwright-benchmark-results',
	fullyParallel: false,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	workers: 1,
	timeout: 180_000,
	reporter: 'list',
	use: { baseURL, trace: 'on-first-retry' },
	projects: [
		{
			name: 'chrome-benchmark',
			use: {
				...devices['Desktop Chrome'],
				headless: false,
				launchOptions: {
					executablePath: chromeExecutablePath,
					args: [
						'--no-sandbox',
						'--enable-webgl',
						'--ignore-gpu-blocklist',
						'--enable-unsafe-webgpu',
						'--ozone-platform=x11',
						'--use-gl=angle',
						'--use-angle=vulkan',
						'--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
					],
				},
			},
		},
	],
	...(process.env.PLAYWRIGHT_BENCHMARK_SKIP_WEB_SERVER === '1'
		? {}
		: {
				webServer: {
					command: `node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port ${port} --configLoader runner`,
					url: baseURL,
					reuseExistingServer: !process.env.CI,
					timeout: 180_000,
				},
			}),
});
