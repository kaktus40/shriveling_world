import type { RawConePrecompute } from '$lib/domain/precompute';

type TaskScheduler = (task: () => void) => void;
type RawConeCompute = (year: number) => Promise<RawConePrecompute>;

interface PendingEntry {
  readonly promise: Promise<RawConePrecompute>;
  resolve(value: RawConePrecompute): void;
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

/** CPU-resident cache for yearly raw-cone precomputes. */
export interface RawConesCache {
	schedule(years: readonly number[]): void;
	has(year: number): boolean;
	get(year: number): Promise<RawConePrecompute>;
	dispose(): void;
}

export function createRawConesCache(
	compute: RawConeCompute,
	scheduleTask: TaskScheduler = defaultScheduleTask,
): RawConesCache {
	const cache = new Map<number, RawConePrecompute>();
	const pending = new Map<number, PendingEntry>();
	let idleYears: number[] = [];
	let idleIndex = 0;
	let priorityYear: number | null = null;
	let scheduled = false;
	let running = false;
	let disposed = false;
	let generation = 0;

	function ensurePending(year: number): PendingEntry {
		const existing = pending.get(year);
		if (existing) {
			return existing;
		}
		let resolve!: (value: RawConePrecompute) => void;
		let reject!: (reason: unknown) => void;
		const promise = new Promise<RawConePrecompute>((res, rej) => {
			resolve = res;
			reject = rej;
		});
		const entry: PendingEntry = { promise, resolve, reject };
		pending.set(year, entry);
		return entry;
	}

	function resolvePending(year: number, value: RawConePrecompute): void {
		const entry = pending.get(year);
		entry?.resolve(value);
		pending.delete(year);
	}

	function rejectPending(year: number, reason: unknown): void {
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

	function schedule(years: readonly number[]): void {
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
		priorityYear = null;
		kick();
	}

	function get(year: number): Promise<RawConePrecompute> {
		if (disposed) {
			return Promise.reject(new Error('Raw-cones cache has been disposed'));
		}
		const cached = cache.get(year);
		if (cached) {
			return Promise.resolve(cached);
		}
		const pendingEntry = pending.get(year);
		if (pendingEntry) {
			return pendingEntry.promise;
		}
		const createdPendingEntry = ensurePending(year);
		priorityYear = year;
		kick();
		return createdPendingEntry.promise;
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
		has,
		get,
		dispose,
	};
}
