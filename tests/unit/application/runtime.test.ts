import { describe, expect, it } from 'vitest';
import { createAppRuntime, warmAppRuntime } from '$lib/application/runtime';
import { createAppShellRuntime } from '$lib/application/app';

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

	it('creates the app shell runtime as a warmable lifecycle', async () => {
		const shellRuntime = createAppShellRuntime();

		expect(shellRuntime.runtime.computeSession.dirtyTickThreshold).toBeGreaterThan(0);
		expect(shellRuntime.runtime.getProfile('webgl2').warm).toBe(true);
		expect(shellRuntime.runtime.getProfile('webgpu').warm).toBe(true);
		expect(shellRuntime.runtime.getProfile('cpu').warm).toBe(false);
		await shellRuntime.runtimeReady;

		expect(shellRuntime.runtime.getProfile('webgl2').warm).toBe(true);
		expect(shellRuntime.runtime.getProfile('webgpu').warm).toBe(true);
		expect(shellRuntime.runtime.getProfile('cpu').warm).toBe(false);
		await shellRuntime.dispose();
	});

	it('can still warm cpu explicitly for oracle workflows', async () => {
		const shellRuntime = createAppShellRuntime(['cpu']);

		expect(shellRuntime.runtime.getProfile('cpu').warm).toBe(true);
		await shellRuntime.runtimeReady;

		expect(shellRuntime.runtime.getProfile('cpu').warm).toBe(true);
		await shellRuntime.dispose();
	});
});
