import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [sveltekit()],
	cacheDir: '/tmp/shriveling-world-vite-cache',
	test: {
		globals: true,
	},
});
