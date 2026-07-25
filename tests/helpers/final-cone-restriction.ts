import type { FinalConeRestrictionMode } from '$lib/domain/precompute';

export function decodeFinalConeRestrictionMode(encoded: number): FinalConeRestrictionMode {
	switch (encoded) {
		case 0: return 'raw';
		case 1: return 'cones-only';
		case 2: return 'country-only';
		case 3: return 'country-and-cones';
		default: return 'country-and-cones';
	}
}
