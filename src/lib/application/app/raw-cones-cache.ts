import type { RawConePrecompute } from '$lib/domain/topology';

type TaskScheduler = (task: () => void) => void;
type CacheCompute<T> = (year: number) => Promise<T>;

interface PendingEntry<T> {
	readonly promise: Promise<T>;
	resolve(value: T): void;
	reject(reason: unknown): void;
}

function defaultScheduleTask(task: () => void): void {
	if (typeof requestIdleCallback === 'function') {
		requestIdleCallback(() => task(), { timeout: 1000 });
		return;
	}
	queueMicrotask(task);
}

function uniqueYears(years: readonly number[]): number[] {
	const seen = new Set<number>();
	const result: number[] = [];
	for (const year of years) {
		if (seen.has(year)) {
			continue;
		}
		seen.add(year);
		result.push(year);
	}
	return result;
}

/** Cache for yearly raw-cone outputs. */
export interface RawConesCache<T = RawConePrecompute> {
	schedule(years: readonly number[], priorityYear?: number | null): void;
	recenter(centerYear: number, windowYears: readonly number[]): void;
	has(year: number): boolean;
	get(year: number): Promise<T>;
	dispose(): void;
}

export function createRawConesCache<T = RawConePrecompute>(
	compute: CacheCompute<T>,
	scheduleTask: TaskScheduler = defaultScheduleTask,
): RawConesCache<T> {
  const cache = new Map<number, T>();
  const pending = new Map<number, PendingEntry<T>>();
	let idleYears: number[] = [];
	let idleIndex = 0;
	let priorityYear: number | null = null;
	let scheduled = false;
	let running = false;
	let disposed = false;
	let generation = 0;

	function ensurePending(year: number): PendingEntry<T> {
		const existing = pending.get(year);
		if (existing) {
			return existing;
		}
		let resolve!: (value: T) => void;
		let reject!: (reason: unknown) => void;
		const promise = new Promise<T>((res, rej) => {
			resolve = res;
			reject = rej;
		});
		const entry: PendingEntry<T> = { promise, resolve, reject };
		// Prefetch entries may never get a consumer: mark the promise handled to avoid
		// unhandledrejection spam while real consumers keep their own handlers.
		promise.catch(() => { /* intentionally ignored */ });
		pending.set(year, entry);
		return entry;
	}

	function resolvePending(year: number, value: T): void {
		const entry = pending.get(year);
		entry?.resolve(value);
		pending.delete(year);
	}

	function rejectPending(year: number, reason: unknown): void {
		console.warn(`[raw-cones-cache] year ${year} compute failed: ${reason instanceof Error ? reason.message : String(reason)}`);
		const entry = pending.get(year);
		entry?.reject(reason);
		pending.delete(year);
	}

	function nextIdleYear(): number | null {
		while (idleIndex < idleYears.length) {
			const year = idleYears[idleIndex];
			idleIndex += 1;
			if (year !== undefined && !cache.has(year) && !pending.has(year)) {
				return year;
			}
		}
		return null;
	}

	function takeNextYear(): number | null {
		if (priorityYear !== null) {
			const year = priorityYear;
			priorityYear = null;
			if (!cache.has(year)) {
				return year;
			}
		}
		return nextIdleYear();
	}

	function kick(): void {
		if (disposed || scheduled || running) {
			return;
		}
		scheduled = true;
		scheduleTask(() => {
			void drain();
		});
	}

	async function drain(): Promise<void> {
		if (disposed) {
			return;
		}
		const currentGeneration = generation;
		scheduled = false;
		running = true;
		try {
			const year = takeNextYear();
			if (year === null) {
				return;
			}
			if (cache.has(year)) {
				resolvePending(year, cache.get(year)!);
			} else {
				const pendingEntry = ensurePending(year);
				try {
					const value = await compute(year);
					if (disposed || generation !== currentGeneration) {
						return;
					}
					cache.set(year, value);
					pendingEntry.resolve(value);
					pending.delete(year);
				} catch (error) {
					rejectPending(year, error);
				}
			}
		} finally {
			running = false;
			if (!disposed && (priorityYear !== null || idleIndex < idleYears.length)) {
				kick();
			}
		}
	}

	function schedule(years: readonly number[], nextPriorityYear: number | null = null): void {
		if (disposed) {
			return;
		}
		generation += 1;
		cache.clear();
		for (const [year, entry] of pending.entries()) {
			entry.reject(new Error('Raw-cones cache was rescheduled'));
			pending.delete(year);
		}
		idleYears = uniqueYears(years);
		idleIndex = 0;
		priorityYear = nextPriorityYear;
		kick();
	}

	function recenter(centerYear: number, windowYears: readonly number[]): void {
		if (disposed) {
			return;
		}
		const windowSet = new Set(windowYears);
		const nextIdleYears = uniqueYears(windowYears);
		
		for (const [year, value] of cache) {
			if (!windowSet.has(year)) {
				cache.delete(year);
			}
		}
		
		for (const [year, entry] of pending) {
			if (!windowSet.has(year)) {
				entry.reject(new Error('Raw-cones cache was recentered'));
				pending.delete(year);
			}
		}
		
		idleYears = nextIdleYears;
		idleIndex = 0;
		priorityYear = centerYear;
		kick();
	}

	function get(year: number): Promise<T> {
		if (disposed) {
			return Promise.reject(new Error('Raw-cones cache has been disposed'));
		}
		const cached = cache.get(year);
		if (cached) {
			return Promise.resolve(cached);
		}
		const pendingEntry = pending.get(year);
		if (pendingEntry) {
			return pendingEntry.promise as Promise<T>;
		}
		const createdPendingEntry = ensurePending(year);
		priorityYear = year;
		kick();
		return createdPendingEntry.promise as Promise<T>;
	}

	function has(year: number): boolean {
		return cache.has(year);
	}

	function dispose(): void {
		disposed = true;
		generation += 1;
		idleYears = [];
		idleIndex = 0;
		priorityYear = null;
		running = false;
		cache.clear();
		for (const [year, entry] of pending.entries()) {
			entry.reject(new Error('Raw-cones cache has been disposed'));
			pending.delete(year);
		}
	}

	return {
		schedule,
		recenter,
		has,
		get,
		dispose,
	};
}
