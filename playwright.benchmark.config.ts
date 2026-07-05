import { defineConfig, devices } from '@playwright/test';

const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: './benchmark',
	outputDir: '/tmp/shriveling_world_playwright-benchmark-results',
	fullyParallel: false,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	workers: 1,
	reporter: 'list',
	use: { baseURL, trace: 'on-first-retry' },
	projects: [
		{
			name: 'chrome-benchmark',
			use: {
				...devices['Desktop Chrome'],
				headless: false,
				launchOptions: {
					executablePath: '/usr/bin/google-chrome',
					args: [
						'--no-sandbox',
						'--ozone-platform=x11',
						'--enable-unsafe-webgpu',
						'--ignore-gpu-blocklist',
						'--use-gl=angle',
						'--use-angle=vulkan',
						'--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan,WebGPU,UnsafeWebGPU',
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
