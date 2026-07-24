import { describe, expect, it, vi } from 'vitest';
import { createRawConesCache } from '$lib/application/app/raw-cones-cache';

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

describe('raw-cones cache', () => {
	it('keeps the idle order provided to schedule and computes years in sequence', async () => {
		const compute = vi.fn(async (year: number) => ({
			cityCount: 1,
			azimuthSampleCount: 360,
			coneLengthMeters: 7_000_000,
			attenuationRadians: 0.25,
			coneAlphaRadians: new Float32Array([year]),
			rawConeRimEcef: new Float32Array([year, year, year, year]),
		}));
		const cache = createRawConesCache(compute, (task) => task());

		cache.schedule([2024, 2025, 2026]);
		const payload = await cache.get(2025);

		expect(payload.rawConeRimEcef[0]).toBe(2025);
		expect((await cache.get(2026)).rawConeRimEcef[0]).toBe(2026);
		expect(compute.mock.calls.map(([year]) => year)).toEqual([2024, 2025, 2026]);
	});

	it('clears the previous cache when a new schedule is provided', async () => {
		const compute = vi.fn(async (year: number) => ({
			cityCount: 1,
			azimuthSampleCount: 360,
			coneLengthMeters: 7_000_000,
			attenuationRadians: 0.25,
			coneAlphaRadians: new Float32Array([year]),
			rawConeRimEcef: new Float32Array([year, year, year, year]),
		}));
		const cache = createRawConesCache(compute, (task) => task());

		cache.schedule([2024]);
		expect((await cache.get(2024)).rawConeRimEcef[0]).toBe(2024);
		expect(compute).toHaveBeenCalledTimes(1);

		cache.schedule([2024]);
		expect((await cache.get(2024)).rawConeRimEcef[0]).toBe(2024);
		expect(compute).toHaveBeenCalledTimes(2);
	});

	it('prioritizes a missing requested year before resuming idle work', async () => {
		const order: number[] = [];
		const deferredByYear = new Map<number, ReturnType<typeof deferred<{ year: number }>>>();
		const compute = vi.fn(async (year: number) => {
			order.push(year);
			const handle = deferred<{ year: number }>();
			deferredByYear.set(year, handle);
			return handle.promise.then(() => ({
				cityCount: 1,
				azimuthSampleCount: 360,
				coneLengthMeters: 7_000_000,
				attenuationRadians: 0.25,
				coneAlphaRadians: new Float32Array([year]),
				rawConeRimEcef: new Float32Array([year, year, year, year]),
			}));
		});
		const cache = createRawConesCache(compute, (task) => task());

		cache.schedule([2024, 2025, 2026]);
		await Promise.resolve();

		const requested = cache.get(2026);
		expect(order).toEqual([2024]);
		deferredByYear.get(2024)?.resolve({ year: 2024 });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(order).toEqual([2024, 2026]);
		deferredByYear.get(2026)?.resolve({ year: 2026 });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect((await requested).rawConeRimEcef[0]).toBe(2026);
		deferredByYear.get(2025)?.resolve({ year: 2025 });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(order).toEqual([2024, 2026, 2025]);
	});

	it('reuses the cached payload reference for repeated gets', async () => {
		const payload = {
			cityCount: 1,
			azimuthSampleCount: 360,
			coneLengthMeters: 7_000_000,
			attenuationRadians: 0.25,
			coneAlphaRadians: new Float32Array([1]),
			rawConeRimEcef: new Float32Array([1, 1, 1, 1]),
		};
		const compute = vi.fn(async () => payload);
		const cache = createRawConesCache(compute, (task) => task());

		cache.schedule([2024]);
		const first = await cache.get(2024);
		const second = await cache.get(2024);

		expect(first).toBe(payload);
		expect(second).toBe(payload);
		expect(compute).toHaveBeenCalledTimes(1);
	});
});
