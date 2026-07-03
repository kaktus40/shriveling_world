import type {
	StaticTownPrecompute,
	RawConePrecompute,
	DynamicTownPrecompute,
	ConeIntersectionOraclePrecompute,
} from '$lib/domain/precompute';
import { runCpuConeIntersectionStage } from '$lib/compute/cpu/cone';
import { computeRawConePrecomputeCpu, computeDynamicTownPrecomputeForYearCpu } from '$lib/domain/precompute';
import type { PreparedDataset } from '$lib/domain/data';

/** Cache key that identifies a unique intersection computation. */
export interface LazyCacheKey {
	readonly datasetKey: string;
	readonly year: number;
	readonly angularPrecisionDeg: number;
}

/** Pending or resolved cache entry. */
interface CacheEntry {
	readonly promise: Promise<ConeIntersectionOraclePrecompute>;
	resolved: boolean;
}

/** Public API of the lazy intersection cache. */
export interface LazyConeCache {
	getOrCompute(key: LazyCacheKey, fallback: () => ConeIntersectionOraclePrecompute): Promise<ConeIntersectionOraclePrecompute>;
	prewarm(
		preparedDataset: PreparedDataset,
		staticTown: StaticTownPrecompute,
		shape: import('$lib/domain/precompute').ConeShape,
		azimuthSampleCount: number,
		coneLengthMeters: number,
		angularPrecisionDeg: number,
		requestedYear: number,
	): void;
	cancelWarming(): void;
	clear(): void;
}

function cacheKeyToString(key: LazyCacheKey): string {
	return `${key.datasetKey}:${key.year}:${key.angularPrecisionDeg}`;
}

/** Creates a lazy intersection cache for the cone pipeline. */
export function createLazyConeCache(): LazyConeCache {
	const store = new Map<string, CacheEntry>();
	let warmingCancelled = false;

	return {
		getOrCompute(
			key: LazyCacheKey,
			fallback: () => ConeIntersectionOraclePrecompute,
		): Promise<ConeIntersectionOraclePrecompute> {
			const strKey = cacheKeyToString(key);
			const existing = store.get(strKey);
			if (existing) return existing.promise;

			const entry: CacheEntry = {
				promise: Promise.resolve().then(() => fallback()),
				resolved: false,
			};
			entry.promise.then(() => { entry.resolved = true; }).catch(() => { entry.resolved = false; });
			store.set(strKey, entry);
			return entry.promise;
		},

		prewarm(
			preparedDataset: PreparedDataset,
			staticTown: StaticTownPrecompute,
			shape: import('$lib/domain/precompute').ConeShape,
			azimuthSampleCount: number,
			coneLengthMeters: number,
			angularPrecisionDeg: number,
			requestedYear: number,
		): void {
			if (typeof requestIdleCallback === 'undefined') return;

			const years = preparedDataset.yearValues.filter((y) => y !== requestedYear);
			if (years.length === 0) return;

			warmingCancelled = false;

			const datasetKey = staticTown.datasetKey;
			requestIdleCallback(
				() => {
					if (warmingCancelled) return;
					for (const warmYear of years) {
						if (warmingCancelled) break;
						const strKey = cacheKeyToString({ datasetKey, year: warmYear, angularPrecisionDeg });
						if (store.has(strKey)) continue;

						try {
							const dynamicTown = computeDynamicTownPrecomputeForYearCpu(
								preparedDataset,
								staticTown,
								warmYear,
							);
							const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
								shape,
								azimuthSampleCount,
								coneLengthMeters,
							});
							const entry: CacheEntry = {
								promise: Promise.resolve().then(() =>
									runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle'),
								),
								resolved: false,
							};
							entry.promise.then(() => { entry.resolved = true; }).catch(() => {});
							store.set(strKey, entry);
						} catch {
							// Background warming failure is non-fatal
						}
					}
				},
				{ timeout: 8000 },
			);
		},

		cancelWarming(): void {
			warmingCancelled = true;
		},

		clear(): void {
			warmingCancelled = true;
			store.clear();
		},
	};
}
