import type { ConeIntersectionOraclePrecompute } from '../../domain/precompute';

export interface ConeIntersectionAnnualCache {
	get(year: number): ConeIntersectionOraclePrecompute | undefined;
	set(year: number, data: ConeIntersectionOraclePrecompute): void;
	has(year: number): boolean;
	years(): number[];
	clear(): void;
}

export function createConeIntersectionAnnualCache(): ConeIntersectionAnnualCache {
	const store = new Map<number, ConeIntersectionOraclePrecompute>();

	return {
		get(year: number): ConeIntersectionOraclePrecompute | undefined {
			return store.get(year);
		},

		set(year: number, data: ConeIntersectionOraclePrecompute): void {
			store.set(year, data);
		},

		has(year: number): boolean {
			return store.has(year);
		},

		years(): number[] {
			return Array.from(store.keys()).sort((a, b) => a - b);
		},

		clear(): void {
			store.clear();
		},
	};
}
