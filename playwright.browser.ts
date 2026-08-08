import { existsSync } from 'node:fs';

const BASE_CHROME_ARGS = [
	'--no-sandbox',
	'--enable-webgl',
	'--ignore-gpu-blocklist',
	'--enable-unsafe-webgpu',
	'--use-gl=angle',
	'--use-angle=vulkan',
	'--ozone-platform=x11',
	'--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
	// Déporter la fenêtre hors écran pour ne pas perturber le travail
	'--window-position=-10000,-10000',
	'--window-size=800,600',
	// Désactiver les notifications et popups
	'--disable-notifications',
	'--no-first-run',
] as const;

export function resolveBrowserExecutablePath(candidates: readonly (string | undefined)[]): string | undefined {
	for (const candidate of candidates) {
		if (typeof candidate === 'string' && candidate.length > 0 && existsSync(candidate)) {
			return candidate;
		}
	}
	return undefined;
}

export function buildBrowserLaunchArgs(): string[] {
	const args = [...BASE_CHROME_ARGS];
	return args;
}
