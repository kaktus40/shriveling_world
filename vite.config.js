import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	cacheDir: '/tmp/shriveling_world_vite-cache',
	plugins: [sveltekit()],
	server: {
		fs: {
			allow: ['..'],
		},
	},
	test: {
		environment: 'node',
		include: ['tests/**/*.test.ts']
	}
});
