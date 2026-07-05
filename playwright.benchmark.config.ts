import { defineConfig, devices } from '@playwright/test';

const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;

const chromiumWebGpuArgs = [
	'--no-sandbox',
	'--ozone-platform=x11',
	'--enable-unsafe-webgpu',
	'--ignore-gpu-blocklist',
	'--use-gl=angle',
	'--use-angle=vulkan',
	'--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan,WebGPU,UnsafeWebGPU',
];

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
			name: 'brave-benchmark',
			use: {
				...devices['Desktop Chrome'],
				headless: false,
				launchOptions: {
					executablePath: '/usr/bin/brave',
					args: chromiumWebGpuArgs,
				},
			},
		},
		{
			name: 'chrome-benchmark',
			use: {
				...devices['Desktop Chrome'],
				headless: false,
				launchOptions: {
					executablePath: '/usr/bin/google-chrome',
					args: chromiumWebGpuArgs,
				},
			},
		},
		{
			name: 'firefox-benchmark',
			use: {
				...devices['Desktop Firefox'],
				headless: false,
				launchOptions: {
					executablePath: '/usr/bin/firefox',
					args: [
						'--no-sandbox',
					],
					firefoxUserPrefs: {
						'dom.webgpu.enabled': true,
						'gfx.webrender.all': true,
					},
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
