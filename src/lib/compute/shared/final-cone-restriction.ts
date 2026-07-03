export type FinalConeRestrictionMode =
	| 'raw'
	| 'country-only'
	| 'cones-only'
	| 'country-and-cones';

export function encodeFinalConeRestrictionMode(mode: FinalConeRestrictionMode): number {
	switch (mode) {
		case 'raw': return 0;
		case 'cones-only': return 1;
		case 'country-only': return 2;
		case 'country-and-cones': return 3;
	}
}

export function decodeFinalConeRestrictionMode(encoded: number): FinalConeRestrictionMode {
	switch (encoded) {
		case 0: return 'raw';
		case 1: return 'cones-only';
		case 2: return 'country-only';
		case 3: return 'country-and-cones';
		default: return 'country-and-cones';
	}
}
