import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default {
	// IIFE bundle loaded via <script> tag (no ES module dynamic-import chunks).
	build: {
		outDir: resolve(__dirname, 'debug/dist'),
		emptyOutDir: true,
		lib: {
			entry: resolve(__dirname, 'debug/pipeline-entry.ts'),
			name: '__DEBUG_PIPELINE__',
			formats: ['iife'],
			fileName: () => 'pipeline.iife.js',
		},
		target: 'esnext',
		minify: false,
		sourcemap: true,
		rollupOptions: {
			output: {
				// Single file: everything inlined, no dynamic import chunks.
				inlineDynamicImports: true,
			},
		},
	},
	resolve: {
		alias: {
			$lib: resolve(__dirname, 'src/lib'),
		},
	},
	logLevel: 'info',
};
