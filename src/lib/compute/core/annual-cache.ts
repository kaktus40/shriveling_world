/** Cache entry keyed by year. */
export interface AnnualCacheEntry<T> {
	readonly year: number;
	readonly value: T;
	readonly warmedAt: number;
	readonly source: 'background' | 'on-demand';
}

/** Generic year-indexed cache contract. */
export interface AnnualCache<T> {
	get(year: number): T | undefined;
	set(year: number, value: T, source?: AnnualCacheEntry<T>['source']): AnnualCacheEntry<T>;
	has(year: number): boolean;
	clear(): void;
	entries(): readonly AnnualCacheEntry<T>[];
}

/** Creates a year-indexed cache used by replay and background warming. */
export function createAnnualCache<T>(): AnnualCache<T> {
	const entries = new Map<number, AnnualCacheEntry<T>>();

	return {
		get(year: number): T | undefined {
			return entries.get(year)?.value;
		},
		set(year: number, value: T, source: AnnualCacheEntry<T>['source'] = 'on-demand'): AnnualCacheEntry<T> {
			const entry: AnnualCacheEntry<T> = {
				year,
				value,
				warmedAt: Date.now(),
				source,
			};
			entries.set(year, entry);
			return entry;
		},
		has(year: number): boolean {
			return entries.has(year);
		},
		clear(): void {
			entries.clear();
		},
		entries(): readonly AnnualCacheEntry<T>[] {
			return Array.from(entries.values());
		},
	};
}

/** Typical annual payload reused by the cone path. */
export interface AnnualReplayPayload {
	readonly tMin?: Float32Array;
	readonly rawConeAlphas?: Float32Array;
}

