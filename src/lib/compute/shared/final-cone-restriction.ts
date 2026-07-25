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
