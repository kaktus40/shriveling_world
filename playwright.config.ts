import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const port = 4173;
const baseURL = `http://127.0.0.1:${port}`;
const browserExecutablePath = [
	process.env.PLAYWRIGHT_BROWSER_PATH,
	process.env.PLAYWRIGHT_BROWSER_BINARY,
	'/usr/bin/brave-beta',
	'/usr/bin/google-chrome-stable',
	'/usr/bin/google-chrome',
	'/usr/bin/chromium',
	'/usr/bin/chromium-browser',
].find((path) => existsSync(path));

export default defineConfig({
	testDir: './tests/e2e',
	outputDir: '/tmp/shriveling_world_playwright-results',
	fullyParallel: false,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 1 : 1,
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
				...(browserExecutablePath
					? {
						launchOptions: {
							executablePath: browserExecutablePath,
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
					}
					: {}),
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
