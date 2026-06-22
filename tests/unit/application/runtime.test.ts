import { describe, expect, it } from 'vitest';
import { createAppRuntime, warmAppRuntime } from '$lib/application/runtime';

describe('app runtime', () => {
	it('keeps one warm state per profile', async () => {
		const runtime = createAppRuntime();

		expect(runtime.computeSession.dirtyTickThreshold).toBeGreaterThan(0);
		expect(runtime.getProfile('cpu').warm).toBe(false);
		await runtime.ensureWarm('cpu');

		const warmed = runtime.getProfile('cpu');
		expect(warmed.warm).toBe(true);
		expect(warmed.warmStartedAt).toBeDefined();
		expect(warmed.warmCompletedAt).toBeDefined();
	});

	it('warms multiple profiles without recreating the session', async () => {
		const runtime = createAppRuntime();
		await warmAppRuntime(runtime, ['webgl2', 'webgpu']);

		expect(runtime.getProfile('webgl2').warm).toBe(true);
		expect(runtime.getProfile('webgpu').warm).toBe(true);
		expect(runtime.getProfile('cpu').warm).toBe(false);
	});
});
