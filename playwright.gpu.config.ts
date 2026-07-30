import { defineConfig, devices } from '@playwright/test';
import { buildBrowserLaunchArgs, resolveBrowserExecutablePath } from './playwright.browser';

const port = 4175;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: './tests/e2e-webgpu',
	outputDir: '/tmp/shriveling_world_playwright-gpu-results',
	fullyParallel: false,
	retries: 0,
	workers: 1,
	timeout: 180_000,
	reporter: 'list',
	use: { baseURL, trace: 'on-first-retry' },
	projects: [
		{
			name: 'gpu',
			use: {
				...devices['Desktop Chrome'],
				headless: false,
				launchOptions: {
					executablePath: resolveBrowserExecutablePath(['/usr/bin/chromium', '/usr/bin/chromium-browser']),
					args: buildBrowserLaunchArgs(),
				},
			},
		},
	],
	webServer: {
		command: `node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port ${port} --configLoader runner`,
		url: baseURL,
		reuseExistingServer: !process.env.CI,
		timeout: 180_000,
	},
});
