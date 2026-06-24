import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const APP_COMPONENT_DIR = join(ROOT, 'src', 'lib', 'components', 'app');
const APP_PAGE_FILE = join(ROOT, 'src', 'routes', 'app', '+page.svelte');

const BANNED_PATTERNS = [
	{
		name: 'local replay scheduler',
		pattern: /\bcreateReplayScheduler\s*\(/g,
		message: 'Use the central app replay coordinator instead of a local replay scheduler.',
	},
	{
		name: 'local dirty state',
		pattern: /\b(?:let|const)\s+dirty\s*=\s*/g,
		message: 'Keep dirty state in the compute session, not in app-layer components.',
	},
	{
		name: 'local tick counter',
		pattern: /\b(?:let|const)\s+tickCount\s*=\s*/g,
		message: 'Keep tickCount in the compute session, not in app-layer components.',
	},
];

async function main() {
	const files = [
		APP_PAGE_FILE,
		...(await listFiles(APP_COMPONENT_DIR)),
	];

	const errors = [];
	for (const file of files) {
		const text = await readFile(file, 'utf8');
		for (const rule of BANNED_PATTERNS) {
			if (rule.pattern.test(text)) {
				errors.push(`${relative(ROOT, file)}: ${rule.message}`);
			}
			rule.pattern.lastIndex = 0;
		}
	}

	if (errors.length > 0) {
		console.error('Replay gate lint failed:');
		for (const error of errors) {
			console.error(`- ${error}`);
		}
		process.exitCode = 1;
		return;
	}

	console.log('Replay gate lint passed.');
}

async function listFiles(dir) {
	const entries = await readdir(dir, { withFileTypes: true });
	const files = [];
	for (const entry of entries) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...(await listFiles(fullPath)));
			continue;
		}
		if (entry.isFile() && entry.name.endsWith('.svelte')) {
			files.push(fullPath);
		}
	}
	return files;
}

void main();
