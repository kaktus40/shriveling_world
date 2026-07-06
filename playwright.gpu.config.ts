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
	throw new Error('No Chrome executable found for GPU tests');
}

const port = 4175;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: './tests/e2e-webgpu',
	outputDir: '/tmp/shriveling_world_playwright-gpu-results',
	fullyParallel: false,
	retries: 0,
	workers: 1,
	reporter: 'list',
	use: { baseURL, trace: 'on-first-retry' },
	projects: [
		{
			name: 'gpu',
			use: {
				...devices['Desktop Chrome'],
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
	webServer: {
		command: `node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port ${port} --configLoader runner`,
		url: baseURL,
		reuseExistingServer: !process.env.CI,
		timeout: 180_000,
	},
});
