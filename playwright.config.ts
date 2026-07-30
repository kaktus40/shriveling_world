import { defineConfig, devices } from '@playwright/test';
import { buildBrowserLaunchArgs, resolveBrowserExecutablePath } from './playwright.browser';

const port = 4173;
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
	testDir: './tests/e2e',
	outputDir: '/tmp/shriveling_world_playwright-results',
	fullyParallel: false,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 1 : 1,
	timeout: 180_000,
	reporter: 'list',
	use: {
		baseURL,
		trace: 'on-first-retry',
	},
	projects: [
		{
			name: 'chrome',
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
		timeout: 120_000,
	},
});
