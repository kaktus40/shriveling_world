import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;
const braveExecutablePath = ['/usr/bin/brave', '/usr/bin/brave-browser'].find((path) => existsSync(path));

export default defineConfig({
	testDir: './benchmark',
	outputDir: '/tmp/shriveling_world_playwright-benchmark-results',
	fullyParallel: false,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	workers: 1,
	reporter: 'list',
	use: {
		baseURL,
		trace: 'on-first-retry',
	},
	projects: [
		{
			name: 'benchmark',
			use: {
				...devices['Desktop Chrome'],
				...(braveExecutablePath
					? {
							launchOptions: {
								executablePath: braveExecutablePath,
								args: [
									'--no-sandbox',
									'--enable-webgl',
									'--ignore-gpu-blocklist',
									'--use-angle=swiftshader',
									'--enable-unsafe-webgpu',
								],
							},
						}
					: {}),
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
