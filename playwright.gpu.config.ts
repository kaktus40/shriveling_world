import { defineConfig, devices } from '@playwright/test';

const port = 4175;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
	testDir: './tests',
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
				headless: false,
				launchOptions: {
					executablePath: '/usr/bin/brave',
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
	webServer: {
		command: `node ./node_modules/vite/bin/vite.js dev --host 127.0.0.1 --port ${port} --configLoader runner`,
		url: baseURL,
		reuseExistingServer: !process.env.CI,
		timeout: 180_000,
	},
});
